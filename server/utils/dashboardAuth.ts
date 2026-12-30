import type { H3Event } from 'h3'
import { createSessionService } from './projectCenterSession.mjs'

let service: ReturnType<typeof createSessionService> | undefined
export function authService(event: H3Event) {
  const config = useRuntimeConfig(event)
  if (!config.projectCenterPath || !config.projectCenterApiKey || !config.projectID) {
    throw createError({ statusCode: 503, statusMessage: 'Dashboard authentication is not configured.' })
  }
  service ??= createSessionService({
    storage: useStorage('auth'), projectId: String(config.projectID),
    lifetime: Number(config.authSessionLifetime),
    request: (path: string, options: any) => $fetch(`${String(config.projectCenterPath).replace(/\/$/, '')}${path}`, {
      ...options, headers: { 'x-api-key': String(config.projectCenterApiKey), ...options.headers }, timeout: 20000, retry: 0,
    }),
  })
  return service
}
export function readSessionId(event: H3Event) {
  return getCookie(event, `${useRuntimeConfig(event).authCookieName}_session_v2`)
}
export function clearSessionCookie(event: H3Event) {
  const name = String(useRuntimeConfig(event).authCookieName)
  deleteCookie(event, `${name}_session_v2`, { path: '/' })
  deleteCookie(event, name, { path: '/' })
  event.context.dashboardSession = null
}
export function writeSessionCookie(event: H3Event, id: string, maxAge: number) {
  clearSessionCookie(event)
  setCookie(event, `${useRuntimeConfig(event).authCookieName}_session_v2`, id, {
    httpOnly: true, sameSite: 'lax', secure: getRequestURL(event).protocol === 'https:', path: '/', maxAge,
  })
}
export function assertAuthOrigin(event: H3Event) {
  const origin = getHeader(event, 'origin')
  if (getHeader(event, 'sec-fetch-site') === 'cross-site' || (origin && origin !== getRequestURL(event).origin)) {
    throw createError({ statusCode: 403, statusMessage: 'Cross-origin authentication requests are not allowed.' })
  }
}
export async function requireAuthSession(event: H3Event) {
  setHeader(event, 'Cache-Control', 'no-store')
  if (event.context.dashboardSession) return event.context.dashboardSession
  try {
    const session = await authService(event).get(readSessionId(event))
    if (!session) throw createError({ statusCode: 401, statusMessage: 'Please sign in.' })
    event.context.dashboardSession = session
    return session
  } catch (error: any) {
    if (error.statusCode === 401) clearSessionCookie(event)
    throw error
  }
}
export async function authorizedRequest(event: H3Event, operation: (session: any) => Promise<any>) {
  await requireAuthSession(event)
  try {
    return await authService(event).authorized(readSessionId(event), async (session: any) => {
      event.context.dashboardSession = session
      const result = await operation(session)
      if (String(result?.data?.ERROR_CODE) === '401') {
        throw createError({ statusCode: 401, statusMessage: 'Token expired.' })
      }
      return result
    })
  } catch (error: any) {
    if (error.statusCode === 401) clearSessionCookie(event)
    throw error
  }
}
