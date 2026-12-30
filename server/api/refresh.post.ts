import { assertAuthOrigin, authService, readSessionId, clearSessionCookie } from '../utils/dashboardAuth'

export default defineEventHandler(async event => {
  setHeader(event, 'Cache-Control', 'no-store')
  assertAuthOrigin(event)
  try {
    const session = await authService(event).refresh(readSessionId(event))
    return { valid: true, data: session.user }
  } catch (error: any) {
    if (error.statusCode === 401) clearSessionCookie(event)
    throw error
  }
})
