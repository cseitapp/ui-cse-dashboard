import { requireAuthSession } from '../utils/dashboardAuth'

export default defineEventHandler(async event => {
  try {
    const session = await requireAuthSession(event)
    return { valid: true, data: session.user }
  } catch (error: any) {
    if (error.statusCode === 401) return { valid: false, message: 'Please sign in.' }
    throw error
  }
})
