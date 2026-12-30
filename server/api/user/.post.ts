import { authenticatedClient, rethrowAuthError } from '../../utils/authTransport'
import { energy } from "../utils/energy";

export default defineEventHandler(async (event) => {
    const body = event.context.dashboardSession.user;

    try {
        const res = await authenticatedClient(event, energy).post("api/user", body);
        return res.data;
    } catch (error: any) {
      rethrowAuthError(error)
        console.error("API Error:", error.message);
    }
});