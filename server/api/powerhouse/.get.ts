import { authenticatedClient, rethrowAuthError } from '../../utils/authTransport'
import { energy } from "../utils/energy";

export default defineEventHandler(async (event) => {
    const query = getQuery(event);  // already there ✓

    try {
        const res = await authenticatedClient(event, energy).get("api/dam/powerhouse", {
            params: {
                dam_code: query.dam_code  // forward to upstream API
            }
        });
        return res.data;
    } catch (error: any) {
      rethrowAuthError(error)
        console.error("API Error:", error.message);
    }
});