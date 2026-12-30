import { assertAuthOrigin, authService, readSessionId, clearSessionCookie } from '../utils/dashboardAuth'

export default defineEventHandler(async event => {
  setHeader(event, 'Cache-Control', 'no-store')
  assertAuthOrigin(event)
  const id = readSessionId(event)
  clearSessionCookie(event)
  const result = await authService(event).logout(id)
  return { success: true, remoteLogout: result.remoteLogout }
})
