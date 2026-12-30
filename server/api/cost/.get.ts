import { authenticatedClient, rethrowAuthError } from '../../utils/authTransport'
import { energy } from "../utils/energy";

export default defineEventHandler(async (event) => {
    try {
        const res = await authenticatedClient(event, energy).get("api/cost");
        return res.data;
    } catch (error: any) {
      rethrowAuthError(error)
        console.error("API Error:", error.message);
    }
});