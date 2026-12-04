import {
  apiErrorCodes,
  createTransectRequestSchema,
  transectListQuerySchema,
  transectListResponseSchema,
  transectMapQuerySchema,
  transectMapResponseSchema,
  transectSchema,
  TRANSECTS_PAGE_SIZE,
  updateTransectRequestSchema,
  type Transect,
  type TransectListResponse,
  type TransectMapResponse,
} from "@padvinder/contracts";
import {
  createTransect,
  getTransect,
  getWorkingGroup,
  InvalidCursorError,
  listTransectMap,
  listTransects,
  organizationExists,
  TransectError,
  updateTransect,
  type Db,
  type TransectInput,
  type TransectRecord,
} from "@padvinder/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { apiError, errorResponses } from "../errors";
import type { Actor } from "../permissions/actor";
import { effectiveActor } from "../permissions/confirmation";
import { authorize, decide } from "../permissions/rules";
import { toTransect, transectErrorToApiError } from "../serializers/transects";

const organizationParamsSchema = z.object({ organizationId: z.uuid() });
const transectParamsSchema = z.object({ transectId: z.uuid() });

const notFound = () => apiError(404, apiErrorCodes.notFound, "Not found");

const notOfOrganization = () =>
  apiError(400, apiErrorCodes.invalidRequest, "No working group of this organization", [
    { path: "workingGroupId", message: "No working group of this organization" },
  ]);

/** Runs a transect function; its `TransectError` becomes the matching API error. */
async function mapTransectErrors<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof TransectError) throw transectErrorToApiError(error);
    throw error;
  }
}

/**
 * The working group a body names, when it is one of the organization's. Anything else is 400 at
 * `workingGroupId`, also for a platform admin: the permission rule does not compare organizations.
 */
async function requireWorkingGroupOf(db: Db, workingGroupId: string, organizationId: string) {
  const group = await getWorkingGroup(db, workingGroupId);
  if (!group || group.organizationId !== organizationId) throw notOfOrganization();
  return { workingGroupId: group.workingGroupId, organizationId };
}

/** Whether the editor shows: allowed, or allowed after a passkey confirmation. */
function mayEdit(actor: Actor, record: TransectRecord): boolean {
  const decision = decide(actor, {
    action: "transect.update",
    target: { workingGroupId: record.workingGroupId, organizationId: record.organizationId },
  });
  return decision === "allowed" || decision === "confirm";
}

/**
 * Who looks and when, for the status and running rounds: names follow what the person may see
 * without the admin power a passkey confirms.
 */
const seenBy = (actor: Actor) => ({ viewer: effectiveActor(actor), now: actor.now });

async function loadTransect(db: Db, transectId: string, actor: Actor): Promise<TransectRecord> {
  const record = await getTransect(db, transectId, seenBy(actor));
  if (!record) throw notFound();
  return record;
}

/**
 * The routes that make, change and read an organization's transects. The server makes every ID:
 * this is administration, not a write from the field.
 */
export const transectRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  app.get(
    "/organizations/:organizationId/transects",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "listTransects",
        summary: "One page of an organization's transects by name",
        params: organizationParamsSchema,
        querystring: transectListQuerySchema,
        response: { 200: transectListResponseSchema, ...errorResponses(400, 401, 403, 404) },
      },
    },
    async (request): Promise<TransectListResponse> => {
      const { organizationId } = request.params;
      authorize(request.actor!, { action: "transect.view", target: { organizationId } });
      if (!(await organizationExists(db, organizationId))) throw notFound();
      try {
        return await listTransects(db, {
          organizationId,
          ...seenBy(request.actor!),
          ...request.query,
          pageSize: TRANSECTS_PAGE_SIZE,
        });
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
    "/organizations/:organizationId/transects/map",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "listTransectMap",
        summary: "Every matching transect of an organization with its line, for the map",
        params: organizationParamsSchema,
        querystring: transectMapQuerySchema,
        response: { 200: transectMapResponseSchema, ...errorResponses(400, 401, 403, 404) },
      },
    },
    async (request): Promise<TransectMapResponse> => {
      const { organizationId } = request.params;
      authorize(request.actor!, { action: "transect.view", target: { organizationId } });
      if (!(await organizationExists(db, organizationId))) throw notFound();
      return {
        transects: await listTransectMap(db, {
          organizationId,
          ...request.query,
          ...seenBy(request.actor!),
        }),
      };
    },
  );

  app.post(
    "/organizations/:organizationId/transects",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "createTransect",
        summary: "Make a transect with its drains in walking order",
        params: organizationParamsSchema,
        body: createTransectRequestSchema,
        response: { 201: transectSchema, ...errorResponses(400, 401, 403, 404, 409) },
      },
    },
    async (request, reply): Promise<Transect> => {
      const actor = request.actor!;
      const { organizationId } = request.params;
      // An outsider gets 404 whatever the body says.
      authorize(actor, { action: "transect.view", target: { organizationId } });
      if (!(await organizationExists(db, organizationId))) throw notFound();
      const { workingGroupId, name, kind, active, route } = request.body;
      const target = await requireWorkingGroupOf(db, workingGroupId, organizationId);
      authorize(actor, { action: "transect.create", target });
      const { transectId } = await mapTransectErrors(() =>
        createTransect(
          db,
          { organizationId, workingGroupId, name, kind, active, route },
          { kind: "user", userId: actor.userId },
        ),
      );
      const record = await loadTransect(db, transectId, actor);
      reply.code(201);
      return toTransect(record, mayEdit(actor, record));
    },
  );

  app.get(
    "/transects/:transectId",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "getTransect",
        summary: "One transect with its line and its drains",
        params: transectParamsSchema,
        response: { 200: transectSchema, ...errorResponses(400, 401, 403, 404) },
      },
    },
    async (request): Promise<Transect> => {
      const actor = request.actor!;
      const record = await loadTransect(db, request.params.transectId, actor);
      authorize(actor, {
        action: "transect.view",
        target: { organizationId: record.organizationId },
      });
      return toTransect(record, mayEdit(actor, record));
    },
  );

  app.patch(
    "/transects/:transectId",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "updateTransect",
        summary: "Change a transect; `updatedAt` must be the one it was opened with",
        params: transectParamsSchema,
        body: updateTransectRequestSchema,
        response: { 200: transectSchema, ...errorResponses(400, 401, 403, 404, 409) },
      },
    },
    async (request): Promise<Transect> => {
      const actor = request.actor!;
      const { transectId } = request.params;
      const stored = await loadTransect(db, transectId, actor);
      const { organizationId } = stored;
      authorize(actor, { action: "transect.view", target: { organizationId } });
      const { updatedAt, name, workingGroupId, active, route } = request.body;
      const moveTo =
        workingGroupId !== undefined && workingGroupId !== stored.workingGroupId
          ? await requireWorkingGroupOf(db, workingGroupId, organizationId)
          : undefined;
      authorize(actor, {
        action: "transect.update",
        target: { workingGroupId: stored.workingGroupId, organizationId },
        ...(moveTo ? { moveTo } : {}),
      });
      const patch: Partial<TransectInput> = {};
      if (name !== undefined) patch.name = name;
      if (workingGroupId !== undefined) patch.workingGroupId = workingGroupId;
      if (active !== undefined) patch.active = active;
      if (route !== undefined) patch.route = route;
      await mapTransectErrors(() =>
        updateTransect(
          db,
          { transectId, updatedAt, patch },
          { kind: "user", userId: actor.userId },
        ),
      );
      const record = await loadTransect(db, transectId, actor);
      return toTransect(record, mayEdit(actor, record));
    },
  );
};
