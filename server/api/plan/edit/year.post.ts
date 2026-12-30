import { authenticatedClient, rethrowAuthError } from '../../../utils/authTransport'
import { energy } from "../../utils/energy";

export default defineEventHandler(async (event) => {
  const body = await readBody(event)
//   console.log(body)
  try {
    const res  = await authenticatedClient(event, energy).post("api/plan/year/edit", body)
    return res.data
  } catch (error: any) {
    rethrowAuthError(error)
    console.error("Failed to save year plan:", error?.message)
  }
})
