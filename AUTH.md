# Dashboard authentication

The dashboard uses the same Project Center session service as Budget. The existing
dashboard `PROJECT_ID`, roles, menu endpoint and GENERAL landing page are retained.
Login synchronizes the trusted user profile to the existing dashboard user service
before establishing the browser session.

The browser receives an opaque HttpOnly session cookie; access and refresh tokens
remain in Nitro storage. Expiring tokens refresh automatically, concurrent refreshes
share one operation, and logout removes local access even when remote logout fails.
Old JWT cookies are removed when signing in/out. Existing users must sign in again.

## Configuration

Nuxt uses the existing `API_URL`, `KEY_HEADER`, `PROJECT_ID`, `API_ENERGY`, `API_KEY`
and `TOKEN` variables. Runtime overrides are `NUXT_PROJECT_CENTER_PATH`,
`NUXT_PROJECT_CENTER_API_KEY`, `NUXT_PROJECT_ID`, `NUXT_AUTH_COOKIE_NAME` and
`NUXT_AUTH_SESSION_LIFETIME`. The default absolute session lifetime is 180 days,
with a 30-day refresh idle limit, matching Budget.

The Express API requires `PROJECT_ID` (the dashboard ID), `JWT_ISSUER` (default
`project-center`) and `PC_JWKS_URL` (the Project Center JWKS endpoint), in addition
to its existing database and API key settings. Supply these in each deployment's
environment as well as local development. All `/api` routes require a Project
Center Bearer JWT scoped to the dashboard project. No Budget role rules are copied.

As in Budget, session storage is in memory and supports one Node process.
Restarting it signs users out. Multiple replicas require shared storage and a
distributed refresh lock. Authenticated data responses use `no-store`. The 2-minute server caches for
sum/period/dam/rainfall are partitioned by session; authentication runs before
every cache lookup.

## Verification

From `dashboard`:

```powershell
node --test test/projectCenterSession.test.mjs test/authTransport.test.mjs
npm run build
node --test test/dashboardAuth.integration.mjs
```

From `dashboard_api`:

```powershell
node --test test/jwtAuth.test.js
```

Tests use local mock services and synthetic identities; they do not access the
real Project Center or database.
