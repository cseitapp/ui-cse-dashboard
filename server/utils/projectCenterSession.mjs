import { randomBytes } from 'node:crypto';

const error = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const authError = (statusCode, code, message) => Object.assign(error(statusCode, message), { authCode: code, data: { ERROR_CODE: code } });
const status = err => err?.statusCode || err?.response?.status || err?.status;
const profileFields = ('ROLE_ID ROLE_CODE EMP_ID USER_NAME FULL_NAME_LA FULL_NAME_EN DOB EMAIL GENDER MOBILE PICTURE EMP_STATUS HIRE_DATE POS_ID POS_NAME POS_NAME_EN POS_ORDER POS_DESC TEAM_ID TEAM_NAME SECTION_ID SEC_NAME SEC_NAME_EN SEC_LATITUDE SEC_LONGITUDE SEC_RADIUS BRANCH_ID BR_NAME BR_LATITUDE BR_LONGITUDE BR_RADIUS BR_CODE BR_NAME_EN').split(' ');

function tokens(result) {
  const row = result?.DATA?.[0];
  if (result?.ERROR_CODE !== '00' || !row || typeof row.ACCESS_TOKEN !== 'string' || !row.ACCESS_TOKEN || typeof row.REFRESH_TOKEN !== 'string' || !row.REFRESH_TOKEN || row.TOKEN_TYPE !== 'Bearer' || !Number.isFinite(row.EXPIRES_IN) || row.EXPIRES_IN <= 0 || row.EXPIRES_IN > 2592000 || typeof row.SESSION_ID !== 'string' || !row.SESSION_ID) {
    throw error(502, 'Invalid authentication response from Project Center.');
  }
  return row;
}

/** Tokens come from the configured upstream, never from browser-supplied session data. */
export function createSessionService({ storage, request, now = Date.now, lifetime = 15552000, projectId }) {
  const flights = new Map();
  let lastSweep = -Infinity;
  let sweeping;
  const key = id => `session:${id}`;
  const validId = id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);
  const ttl = Number(lifetime);
  if (!Number.isFinite(ttl) || ttl <= 0 || ttl > 15552000) throw error(503, 'Invalid authentication session lifetime.');

  async function stored(id) {
    if (!validId(id) || flights.get(id)?.cancelled) return null;
    const session = await storage.getItem(key(id));
    if (!session) return null;
    if (!session.user?.USER_NAME || !session.accessToken || !session.refreshToken || !Number.isFinite(session.expiresAt) || !Number.isFinite(session.sessionExpiresAt) || session.sessionExpiresAt <= now() || (session.refreshExpiresAt && session.refreshExpiresAt <= now())) {
      await storage.removeItem(key(id));
      return null;
    }
    return session;
  }

  async function remove(id) {
    if (validId(id)) await storage.removeItem(key(id));
  }

  async function login(input) {
    if (!input || typeof input.userName !== 'string' || !input.userName.trim() || typeof input.password !== 'string' || !input.password) throw error(400, 'Username and password are required.');
    // Nitro's memory driver ignores TTL. Bound abandoned records as new sessions arrive.
    if (storage.getKeys && now() - lastSweep >= 60000 && !sweeping) {
      lastSweep = now();
      sweeping = (async () => {
        for (const item of await storage.getKeys('session:')) {
          if (!item.startsWith('session:')) continue;
          const record = await storage.getItem(item);
          if (!record || !Number.isFinite(record.sessionExpiresAt) || record.sessionExpiresAt <= now() || (record.refreshExpiresAt && record.refreshExpiresAt <= now())) await storage.removeItem(item);
        }
      })().finally(() => { sweeping = undefined; });
    }
    if (sweeping) await sweeping;
    let result;
    try {
      result = await request('/api/auth/login', { method: 'POST', body: {
        project_id: projectId, user_name: input.userName.trim(), password: input.password,
        detail: '1', token: '1',
        device_name: typeof input.device_name === 'string' ? input.device_name.slice(0, 200) : '',
        os: typeof input.os === 'string' ? input.os.slice(0, 100) : '',
        ...(typeof input.push_token === 'string' ? { push_token: input.push_token } : {}),
        ...(typeof input.app_version === 'string' ? { app_version: input.app_version.slice(0, 100) } : {}),
      } });
    } catch (err) {
      throw error([400, 401, 403].includes(status(err)) ? status(err) : 502, 'Unable to sign in to Project Center.');
    }
    if (result?.ERROR_CODE !== '00') return { error: { ERROR_CODE: String(result?.ERROR_CODE || 'AUTH'), ERROR_DESC: String(result?.ERROR_DESC || 'Sign in failed.'), DATA: [] } };
    const row = tokens(result);
    const user = Object.fromEntries(profileFields.filter(field => Object.hasOwn(row, field)).map(field => [field, row[field]]));
    if (typeof user.USER_NAME !== 'string' || !user.USER_NAME || !user.ROLE_ID || !user.ROLE_CODE) throw error(502, 'Missing user profile from Project Center.');
    const id = randomBytes(32).toString('hex');
    const session = {
      user, accessToken: row.ACCESS_TOKEN, refreshToken: row.REFRESH_TOKEN, upstreamSessionId: row.SESSION_ID,
      expiresAt: now() + row.EXPIRES_IN * 1000, sessionExpiresAt: now() + ttl * 1000,
      refreshExpiresAt: now() + 2592000000,
    };
    await storage.setItem(key(id), session, { ttl });
    return { id, user, maxAge: ttl };
  }

  async function refresh(id, observedAccessToken) {
    if (!validId(id)) throw error(401, 'Please sign in.');
    if (flights.has(id)) return flights.get(id).promise;
    const flight = { cancelled: false, promise: null };
    flights.set(id, flight);
    flight.promise = (async () => {
      const session = await stored(id);
      if (!session) throw error(401, 'Please sign in.');
      // A concurrent request may already have rotated this access token.
      if (observedAccessToken && session.accessToken !== observedAccessToken) return session;
      if (session.refreshBlockedToken === session.refreshToken) throw authError(503, '06', 'A refresh completed elsewhere. Waiting for the updated session; please retry later.');
      let result;
      try {
        result = await request('/api/auth/refresh', { method: 'POST', body: { refresh_token: session.refreshToken } });
      } catch (err) {
        if (err?.data?.ERROR_CODE) result = err.data;
        else if (status(err) === 401) {
          await remove(id);
          throw error(401, 'Your session has expired. Please sign in.');
        } else {
          throw error(status(err) === 403 ? 403 : 502, 'Unable to refresh your session. Please try again.');
        }
      }
      if (result?.ERROR_CODE !== '00') {
        const code = String(result?.ERROR_CODE || 'AUTH_RESPONSE');
        if (['03', '04', '05'].includes(code)) {
          await remove(id);
          throw authError(401, code, 'Your session has expired. Please sign in.');
        }
        if (code === '06') {
          const latest = await stored(id);
          if (latest && latest.refreshToken !== session.refreshToken) return latest;
          if (latest && !flight.cancelled) await storage.setItem(key(id), { ...latest, refreshBlockedToken: session.refreshToken }, { ttl: Math.max(1, Math.ceil((latest.sessionExpiresAt - now()) / 1000)) });
          if (flight.cancelled) await remove(id);
        }
        throw authError(503, code, 'Project Center could not refresh the session. Please try again later.');
      }
      const row = tokens(result);
      if (row.SESSION_ID !== session.upstreamSessionId) {
        await remove(id);
        throw error(401, 'The authentication session does not match. Please sign in.');
      }
      // Claims are read only from the token returned by our configured upstream.
      // This is not standalone JWT verification and never accepts client-supplied JWTs.
      if (row.ACCESS_TOKEN.split('.').length === 3) {
        let claims;
        try { claims = JSON.parse(Buffer.from(row.ACCESS_TOKEN.split('.')[1], 'base64url').toString('utf8')); }
        catch { throw error(502, 'Invalid access token from Project Center.'); }
        if ((claims.sub && claims.sub !== session.user.USER_NAME) ||
            (claims.sid && claims.sid !== session.upstreamSessionId) ||
            (claims.emp_id != null && claims.emp_id !== session.user.EMP_ID) ||
            (claims.br_code && claims.br_code !== session.user.BR_CODE) ||
            (claims.roles && claims.roles[projectId] !== session.user.ROLE_CODE)) {
          await remove(id);
          throw error(401, 'Your identity or permissions changed. Please sign in again.');
        }
      }
      if (flight.cancelled || !(await stored(id))) throw error(401, 'Please sign in.');
      const updated = { ...session, refreshBlockedToken: undefined, accessToken: row.ACCESS_TOKEN, refreshToken: row.REFRESH_TOKEN, expiresAt: now() + row.EXPIRES_IN * 1000, refreshExpiresAt: now() + 2592000000 };
      await storage.setItem(key(id), updated, { ttl: Math.max(1, Math.ceil((session.sessionExpiresAt - now()) / 1000)) });
      if (flight.cancelled) { await remove(id); throw error(401, 'Please sign in.'); }
      return updated;
    })().finally(() => { if (flights.get(id) === flight) flights.delete(id); });
    return flight.promise;
  }

  async function get(id) {
    const session = await stored(id);
    if (!session) return null;
    return session.expiresAt <= now() + 30000 ? refresh(id, session.accessToken) : session;
  }

  async function logout(id) {
    // Capture the session without refreshing, then revoke local access before the network call.
    const session = validId(id) ? await storage.getItem(key(id)) : null;
    const flight = flights.get(id);
    if (flight) flight.cancelled = true;
    await remove(id);
    if (!session) return { remoteLogout: true };
    try {
      const result = await request('/api/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${session.accessToken}` }, body: {} });
      return { remoteLogout: result?.ERROR_CODE === '00' };
    } catch { return { remoteLogout: false }; }
  }

  async function authorized(id, operation) {
    const session = await get(id);
    if (!session) throw error(401, 'Please sign in.');
    const run = async current => {
      let result;
      try { result = await operation(current); }
      catch (err) {
        if (status(err) === 401 && err?.data?.ERROR_CODE && String(err.data.ERROR_CODE) !== '401') {
          throw authError(503, String(err.data.ERROR_CODE), 'The upstream API authentication is not configured correctly.');
        }
        throw err;
      }
      if (String(result?.ERROR_CODE) === '401') throw error(401, result.ERROR_DESC || 'Invalid token');
      return result;
    };
    try { return await run(session); }
    catch (err) {
      if (status(err) !== 401) throw err;
      const updated = await refresh(id, session.accessToken);
      try { return await run(updated); }
      catch (retryError) {
        if (status(retryError) === 401) throw authError(403, '403', 'You do not have access to this project.');
        throw retryError;
      }
    }
  }
  return { login, get, refresh, logout, authorized };
}
