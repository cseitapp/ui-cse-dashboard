import { authenticatedClient, rethrowAuthError } from '../../../utils/authTransport'
import { energy } from "../../utils/energy";

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, "id");
  const body = await readBody(event);

  try {
    const res = await authenticatedClient(event, energy).put(`/api/plan/${id}`, {
      energy: body.energy,
      create_by: body.create_by
    });

    return res.data;
  } catch (error: any) {
    rethrowAuthError(error)
    console.error("API Error:", error?.response?.data || error.message);

    throw createError({
      statusCode: error?.response?.status || 500,
      statusMessage: error?.response?.data?.message || "Failed to update plan",
    });
  }
});