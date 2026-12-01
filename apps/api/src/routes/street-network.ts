import {
  apiErrorCodes,
  streetNetworkQuerySchema,
  streetNetworkResponseSchema,
  type StreetNetwork,
} from "@padvinder/contracts";
import { listStreetSegmentsNear, organizationExists, type Db } from "@padvinder/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { apiError, errorResponses } from "../errors";
import { authorize } from "../permissions/rules";

/**
 * The street segments around an organization's drains, for drawing a transect. The box is the
 * envelope of the drains plus `STREET_MARGIN_M`, never one the client chooses.
 */
export const streetNetworkRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  app.get(
    "/street-network",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "getStreetNetwork",
        summary: "The streets and paths around an organization's drains",
        querystring: streetNetworkQuerySchema,
        response: { 200: streetNetworkResponseSchema, ...errorResponses(400, 401, 403, 404) },
      },
    },
    async (request, reply): Promise<StreetNetwork> => {
      const { organizationId } = request.query;
      authorize(request.actor!, { action: "streetNetwork.view", target: { organizationId } });
      if (!(await organizationExists(db, organizationId))) {
        throw apiError(404, apiErrorCodes.notFound, "Not found");
      }
      const network = await listStreetSegmentsNear(db, organizationId);
      reply.header("Cache-Control", "private, max-age=300");
      return network;
    },
  );
};
