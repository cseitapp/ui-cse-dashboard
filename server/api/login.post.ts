import { assertAuthOrigin, authService, readSessionId, writeSessionCookie } from '../utils/dashboardAuth'
import { energy } from './utils/energy'

export default defineEventHandler(async event => {
  setHeader(event, 'Cache-Control', 'no-store')
  assertAuthOrigin(event)
  const input = await readBody(event)
  const service = authService(event)
  const result = await service.login({ userName: input?.username, password: input?.password })
  if (result.error) return { success: false, message: result.error.ERROR_DESC }
  try {
    await service.authorized(result.id, async (session: any) => {
      const response = await energy.post('/api/user', result.user, {
        headers: { Authorization: `Bearer ${session.accessToken}` },
      })
      if (response.data.success !== true) throw createError({ statusCode: 502, statusMessage: 'Unable to save dashboard user.' })
      return response.data
    })
  } catch {
    await service.logout(result.id)
    throw createError({ statusCode: 502, statusMessage: 'Unable to initialize dashboard user.' })
  }
  const oldId = readSessionId(event)
  if (oldId) await service.logout(oldId)
  writeSessionCookie(event, result.id, result.maxAge)
  return { success: true, user: result.user }
})
