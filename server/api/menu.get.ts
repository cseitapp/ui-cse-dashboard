import { rethrowAuthError } from '../utils/authTransport'
import { authorizedRequest, requireAuthSession } from '../utils/dashboardAuth'
// server/api/menu.get.ts
import axios from 'axios'

export default defineEventHandler(async (event) => {
    const config = useRuntimeConfig(event)
    try {
        const roleId = (await requireAuthSession(event)).user.ROLE_ID
        const projectId = config.projectID
        const status = 1

        const url = `${config.projectCenterPath}/api/menu/role?project_id=${projectId}&role_id=${roleId}&status=${status}`
        // console.log(url)
        const res = await authorizedRequest(event, session => axios.get(url, {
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
