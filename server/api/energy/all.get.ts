import { authenticatedClient, rethrowAuthError } from '../../utils/authTransport'

import { energy } from "../utils/energy";
export default defineEventHandler(async (event) => {
    const query = getQuery(event);
    const dateselect = query.dateselect as string;
    try {
        const res = await authenticatedClient(event, energy).get("api/data/all", {
            params: {
                dateselect
            },
        });
        return res.data;
    } catch (error: any) {
      rethrowAuthError(error)
        console.error("API Error:", error.message);
    }
});