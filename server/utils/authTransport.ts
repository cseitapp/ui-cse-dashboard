import type { H3Event } from 'h3'
import type { AxiosInstance } from 'axios'
import { authorizedRequest } from './dashboardAuth'

export function authenticatedClient(event: H3Event, client: AxiosInstance) {
  const request = (method: string, url: string, data?: any, config: any = {}) => authorizedRequest(event, async session => {
    const { replayBody, ...options } = config
    const payload = replayBody ? replayBody() : { data, headers: {} }
    const response = await client.request({ ...options, method, url, data: payload.data,
      headers: { ...config.headers, ...payload.headers, Authorization: `Bearer ${session.accessToken}` },
    })
    if (String(response.data?.ERROR_CODE) === '401') throw createError({ statusCode: 401, statusMessage: 'Token expired.' })
    return response
  })
  return {
    get: (url: string, config?: any) => request('GET', url, undefined, config),
    post: (url: string, data?: any, config?: any) => request('POST', url, data, config),
    put: (url: string, data?: any, config?: any) => request('PUT', url, data, config),
    delete: (url: string, config?: any) => request('DELETE', url, undefined, config),
  }
}

export function rethrowAuthError(error: any) {
  const statusCode = error?.statusCode || error?.response?.status
  if ([401, 403, 503].includes(statusCode)) {
    throw createError({ statusCode, statusMessage: statusCode === 401 ? 'Please sign in.' : statusCode === 403 ? 'Access denied.' : 'Authentication service unavailable.' })
  }
}
