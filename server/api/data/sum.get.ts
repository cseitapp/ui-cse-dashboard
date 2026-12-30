import { defineAuthenticatedCachedHandler } from '../../utils/authCache'
import { authenticatedClient, rethrowAuthError } from '../../utils/authTransport'
import { energy } from "../utils/energy";

export default defineAuthenticatedCachedHandler(async (event) => {
     const query = getQuery(event);
    const dateParam = String(query.dateselect || '').trim();
    const date = dateParam && dateParam !== 'undefined' ? dateParam : new Date().toISOString().slice(0, 10);
    const dam = String(query.dam || '').trim();
    try {
        const res = await authenticatedClient(event, energy).get("api/data/sum/dam", {
            params: {
                date,
                dam,
            },
        });
        return res.data;
    } catch (error: any) {
      rethrowAuthError(error)
        const errorCode = error?.code || error?.cause?.code || 'UNKNOWN_ERROR';
        console.error("Energy API Error:", errorCode, error?.message || 'Request failed');

        throw createError({
            statusCode: 502,
            statusMessage: 'Energy API unavailable',
            data: { code: errorCode },
        });
    }
}, {
    name: 'dashboard-summary',
    maxAge: 120,
    // No SWR: Nitro would serve stale entries of any age (e.g. old year ranges).
    swr: false,
    getKey: (event) => {
        const query = getQuery(event);
        return `${String(query.dateselect || '')}:${String(query.dam || '')}`;
    },
});
