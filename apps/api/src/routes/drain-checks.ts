import {
  animalSuggestionsResponseSchema,
  apiErrorCodes,
  createDrainCheckRequestSchema,
  drainCheckListQuerySchema,
  drainCheckListResponseSchema,
  drainCheckSchema,
  seasonOf,
  updateDrainCheckRequestSchema,
  type AnimalSuggestions,
  type DrainCheck,
  type DrainCheckListResponse,
} from "@padvinder/contracts";
import {
  changeDrainCheck,
  findDrainCheck,
  getDrainCheckTarget,
  getOwnDrainCheck,
  listAnimalSuggestions,
  listDrainChecks,
  organizationExists,
  recordDrainCheck,
  removeDrainCheck,
  toDrainCheck,
  unknownSpeciesIssues,
  type Db,
} from "@padvinder/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { assertNotAhead } from "../clock";
import { apiError, errorResponses } from "../errors";
import { effectiveActor } from "../permissions/confirmation";
import { authorize } from "../permissions/rules";

const checkParamsSchema = z.object({ checkId: z.uuid() });
const organizationParamsSchema = z.object({ organizationId: z.uuid() });
const drainParamsSchema = z.object({ drainId: z.uuid() });

const idInUse = () => apiError(409, apiErrorCodes.idInUse, "This id belongs to another check");
const notFound = () => apiError(404, apiErrorCodes.notFound, "Drain check not found");
const locked = () => apiError(409, apiErrorCodes.checkLocked, "The check can no longer be changed");
const invalidAt = (path: string, message: string) =>
  apiError(400, apiErrorCodes.invalidRequest, message, [{ path, message }]);

export const drainCheckRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  // A field write, sent through the app's queue: a resend after a lost answer gets the stored
  // check before anything is decided, so it never fails on a membership or clearance lost since.
  app.post(
    "/drain-checks",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "recordDrainCheck",
        summary: "Record a drain check. Sending the same id again returns the stored check",
        body: createDrainCheckRequestSchema,
        response: {
          200: drainCheckSchema,
          201: drainCheckSchema,
          ...errorResponses(400, 401, 403, 404, 409),
        },
      },
    },
    async (request, reply): Promise<DrainCheck> => {
      const actor = request.actor!;
      const { body } = request;
      const stored = await findDrainCheck(db, body.id);
      if (stored) {
        if (stored.userId !== actor.userId) throw idInUse();
        return toDrainCheck(stored);
      }
      const target = await getDrainCheckTarget(db, body.drainId);
      if (!target) throw apiError(404, apiErrorCodes.notFound, "Drain not found");
      const observedAt = new Date(body.observedAt);
      authorize(actor, { action: "drainCheck.record", target, at: observedAt });
      assertNotAhead(observedAt, actor.now, "observedAt");
      const speciesIssues = await unknownSpeciesIssues(db, body.animals);
      if (speciesIssues.length > 0) {
        throw apiError(400, apiErrorCodes.invalidRequest, "Unknown species", speciesIssues);
      }
      const result = await recordDrainCheck(db, { ...body, userId: actor.userId, now: actor.now });
      switch (result.outcome) {
        case "created":
          reply.code(201);
          return toDrainCheck(result.check);
        case "existing":
          return toDrainCheck(result.check);
        case "id_in_use":
          throw idInUse();
        case "drain_not_found":
          throw apiError(404, apiErrorCodes.notFound, "Drain not found");
        case "round_unknown":
          // The queue tries again later: the round's start may still be ahead of this check.
          throw apiError(409, apiErrorCodes.roundUnknown, "Round not known (yet)");
        case "round_not_own":
          throw invalidAt("roundId", "Not one's own round");
        case "drain_outside_round":
          throw invalidAt("drainId", "The drain is not in the round's organization");
        default: {
          const unreachable: never = result;
          throw new Error(`Unknown outcome ${JSON.stringify(unreachable)}`);
        }
      }
    },
  );

  app.get(
    "/drain-checks/:checkId",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "getDrainCheck",
        summary: "One's own drain check",
        params: checkParamsSchema,
        response: { 200: drainCheckSchema, ...errorResponses(401, 404) },
      },
    },
    async (request): Promise<DrainCheck> => {
      const actor = request.actor!;
      const check = await getOwnDrainCheck(db, {
        checkId: request.params.checkId,
        userId: actor.userId,
      });
      if (!check) throw notFound();
      return toDrainCheck(check);
    },
  );

  // Sending the same change twice changes nothing the second time.
  app.patch(
    "/drain-checks/:checkId",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "changeDrainCheck",
        summary: "Change one's own drain check, up to 24 hours after it arrived",
        params: checkParamsSchema,
        body: updateDrainCheckRequestSchema,
        response: { 200: drainCheckSchema, ...errorResponses(400, 401, 404, 409) },
      },
    },
    async (request): Promise<DrainCheck> => {
      const actor = request.actor!;
      const stored = await findDrainCheck(db, request.params.checkId);
      if (!stored || stored.deletedAt) throw notFound();
      authorize(actor, { action: "drainCheck.change", ownerId: stored.userId });
      const result = await changeDrainCheck(db, {
        checkId: stored.id,
        userId: actor.userId,
        now: actor.now,
        change: request.body,
      });
      switch (result.outcome) {
        case "changed":
        case "unchanged":
          return toDrainCheck(result.check);
        case "not_found":
          throw notFound();
        case "locked":
          throw locked();
        case "invalid":
          throw apiError(
            400,
            apiErrorCodes.invalidRequest,
            "The changed check breaks a rule",
            result.issues,
          );
        default: {
          const unreachable: never = result;
          throw new Error(`Unknown outcome ${JSON.stringify(unreachable)}`);
        }
      }
    },
  );

  // Removing a removed check answers 204 again, also after 24 hours.
  app.delete(
    "/drain-checks/:checkId",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "removeDrainCheck",
        summary: "Remove one's own drain check, up to 24 hours after it arrived",
        params: checkParamsSchema,
        response: { 204: z.null(), ...errorResponses(401, 404, 409) },
      },
    },
    async (request, reply) => {
      const actor = request.actor!;
      const stored = await findDrainCheck(db, request.params.checkId);
      if (!stored) throw notFound();
      authorize(actor, { action: "drainCheck.change", ownerId: stored.userId });
      const result = await removeDrainCheck(db, {
        checkId: stored.id,
        userId: actor.userId,
        now: actor.now,
      });
      if (result === "not_found") throw notFound();
      if (result === "locked") throw locked();
      return reply.code(204).send(null);
    },
  );

  // The animals this organization notes most, for the order of the app's animal picker.
  app.get(
    "/organizations/:organizationId/animal-suggestions",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "getAnimalSuggestions",
        summary: "The species and other animals of the organization's checks, most used first",
        params: organizationParamsSchema,
        response: { 200: animalSuggestionsResponseSchema, ...errorResponses(401, 403, 404) },
      },
    },
    async (request): Promise<AnimalSuggestions> => {
      const { organizationId } = request.params;
      authorize(request.actor!, { action: "drain.view", target: { organizationId } });
      if (!(await organizationExists(db, organizationId))) {
        throw apiError(404, apiErrorCodes.notFound, "Organization not found");
      }
      return listAnimalSuggestions(db, organizationId);
    },
  );

  // The portal's list of a drain's checks. It changes nothing, so it needs no passkey.
  app.get(
    "/drains/:drainId/checks",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "listDrainChecks",
        summary:
          "A drain's checks of one season, newest first, a page at a time, for coordinators and admins",
        params: drainParamsSchema,
        querystring: drainCheckListQuerySchema,
        response: { 200: drainCheckListResponseSchema, ...errorResponses(400, 401, 403, 404) },
      },
    },
    async (request): Promise<DrainCheckListResponse> => {
      const actor = request.actor!;
      const { drainId } = request.params;
      const target = await getDrainCheckTarget(db, drainId);
      if (!target) throw apiError(404, apiErrorCodes.notFound, "Drain not found");
      authorize(actor, { action: "drainCheck.list", target });
      const season = request.query.season ?? seasonOf(actor.now);
      // Names follow what the person may see without the admin power a passkey confirms.
      const page = await listDrainChecks(db, {
        drainId,
        season,
        viewer: effectiveActor(actor),
        cursor: request.query.cursor,
      });
      return { season, ...page };
    },
  );
};
