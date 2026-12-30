import { defineAuthenticatedCachedHandler } from '../../utils/authCache'
import { authenticatedClient, rethrowAuthError } from '../../utils/authTransport'
import { energy } from "../utils/energy";

export default defineAuthenticatedCachedHandler(async (event) => {
     const query = getQuery(event);
    const start = query.start;
    const end = query.end;
    const code = query.code;
    const type = query.type;
    try {
        const res = await authenticatedClient(event, energy).get("api/data/period", {
            params: {
                start,
                end,
                code,
                type,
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
    name: 'plant-period-data',
    maxAge: 120,
    // No SWR: Nitro would serve stale entries of any age (e.g. old year ranges).
    swr: false,
    getKey: (event) => {
        const query = getQuery(event);
        return [
            query.start,
            query.end,
            query.code,
            query.type,
            query.yearweek_start,
            query.yearweek_end,
        ].map(value => String(value || '')).join(':');
    },
});
