import { rethrowAuthError } from '../utils/authTransport'
import { authorizedRequest } from '../utils/dashboardAuth'
// server/api/menu.get.ts
import axios from 'axios'

export default defineEventHandler(async (event) => {
    const config = useRuntimeConfig(event)
    try {
        const query = getQuery(event)
        const branch = typeof query.branch_code === 'string' ? query.branch_code.trim() : ''
        const url = `${String(config.projectCenterPath).replace(/\/$/, '')}/api/branch`
        // console.log(url)
        const res = await authorizedRequest(event, session => axios.get(url, {
          params: { branch_code: branch },
          headers: {
            'x-api-key': String(config.projectCenterApiKey),
            Authorization: `Bearer ${session.accessToken}`,
          },
        }))
        if(res.data.ERROR_CODE === '00'){
            return res.data
        }
        return {success: false, data: []}
    } catch (err: any) {
      rethrowAuthError(err)
        console.error('Failed to fetch menu:', err?.message)
        return { success: false, data: [] }
    }
})
