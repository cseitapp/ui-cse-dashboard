import { assertAuthOrigin, requireAuthSession } from '../utils/dashboardAuth'

export default defineEventHandler(async event => {
  const path = getRequestURL(event).pathname
  if (!path.startsWith('/api/')) return
  if (!['GET', 'HEAD', 'OPTIONS'].includes(event.method)) assertAuthOrigin(event)
  if (/^\/api\/(login|logout|check-token|refresh)\/?$/.test(path)) return
  await requireAuthSession(event)
})
