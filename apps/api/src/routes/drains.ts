import {
  apiErrorCodes,
  drainListQuerySchema,
  drainListResponseSchema,
  drainMapQuerySchema,
  drainMapResponseSchema,
  drainSchema,
  type Drain,
  type DrainListResponse,
  type DrainMapResponse,
} from "@padvinder/contracts";
import {
  getDrain,
  InvalidCursorError,
  listDrainMapPoints,
  listDrains,
  organizationExists,
  type Db,
} from "@padvinder/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { apiError, errorResponses } from "../errors";
import { authorize } from "../permissions/rules";
import { toDrain, toDrainMapPoint } from "../serializers/drains";

const organizationParamsSchema = z.object({ organizationId: z.uuid() });
const drainParamsSchema = z.object({ drainId: z.uuid() });

const notFound = () => apiError(404, apiErrorCodes.notFound, "Not found");

/** The routes that read an organization's drains. Writing them is the import's job. */
export const drainRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  app.get(
    "/organizations/:organizationId/drains",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "listDrains",
        summary: "One page of an organization's drains in natural order of the municipal number",
        params: organizationParamsSchema,
        querystring: drainListQuerySchema,
        response: { 200: drainListResponseSchema, ...errorResponses(400, 401, 403, 404) },
      },
    },
    async (request): Promise<DrainListResponse> => {
      const { organizationId } = request.params;
      authorize(request.actor!, { action: "drain.view", target: { organizationId } });
      if (!(await organizationExists(db, organizationId))) throw notFound();
      try {
        const page = await listDrains(db, { organizationId, ...request.query });
        return { ...page, drains: page.drains.map(toDrain) };
      } catch (error) {
        if (error instanceof InvalidCursorError) {
          throw apiError(400, apiErrorCodes.invalidRequest, "Invalid cursor", [
            { path: "cursor", message: "Not a cursor this list gave" },
          ]);
        }
        throw error;
      }
    },
  );

  app.get(
    "/organizations/:organizationId/drains/map",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "listDrainMapPoints",
        summary: "Every matching drain of an organization as a point for the map",
        params: organizationParamsSchema,
        querystring: drainMapQuerySchema,
        response: { 200: drainMapResponseSchema, ...errorResponses(400, 401, 403, 404) },
      },
    },
    async (request): Promise<DrainMapResponse> => {
      const { organizationId } = request.params;
      authorize(request.actor!, { action: "drain.view", target: { organizationId } });
      if (!(await organizationExists(db, organizationId))) throw notFound();
      const points = await listDrainMapPoints(db, { organizationId, ...request.query });
      return { drains: points.map(toDrainMapPoint) };
    },
  );

  app.get(
    "/drains/:drainId",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "getDrain",
        summary: "One drain",
        params: drainParamsSchema,
        response: { 200: drainSchema, ...errorResponses(400, 401, 403, 404) },
      },
    },
    async (request): Promise<Drain> => {
      const drain = await getDrain(db, request.params.drainId);
      if (!drain) throw notFound();
      authorize(request.actor!, {
        action: "drain.view",
        target: { organizationId: drain.organizationId },
      });
      return toDrain(drain);
    },
  );
};
