import { createHash } from 'node:crypto'
import type { H3Event } from 'h3'
import { readSessionId, requireAuthSession } from './dashboardAuth'

// Cache data within one validated session, never the HTTP authentication result.
export function defineAuthenticatedCachedHandler(
  handler: (event: H3Event) => Promise<any>,
  options: { name: string; maxAge: number; swr: boolean; getKey: (event: H3Event) => string },
) {
  const cached = defineCachedFunction(async (_scope: string, event: H3Event) => handler(event), {
    ...options,
    getKey: (scope: string, event: H3Event) => `${scope}:${options.getKey(event)}`,
  })
  return defineEventHandler(async event => {
    await requireAuthSession(event)
    const scope = createHash('sha256').update(String(readSessionId(event))).digest('hex')
    setHeader(event, 'Cache-Control', 'no-store')
    return cached(scope, event)
  })
}
