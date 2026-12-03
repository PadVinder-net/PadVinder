import {
  apiErrorCodes,
  MAX_CLOCK_AHEAD_MS,
  roundDetailSchema,
  roundSchema,
  runningRoundResponseSchema,
  startRoundRequestSchema,
  stopRoundRequestSchema,
  type Round,
  type RoundDetail,
  type RunningRoundResponse,
} from "@padvinder/contracts";
import {
  findRound,
  getRoundDetail,
  getRoundTarget,
  getRunningRound,
  startRound,
  stopRound,
  toRound,
  type Db,
} from "@padvinder/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { apiError, errorResponses } from "../errors";
import { authorize } from "../permissions/rules";

const roundParamsSchema = z.object({ roundId: z.uuid() });

const idInUse = () => apiError(409, apiErrorCodes.idInUse, "This id belongs to another round");
const notFound = () => apiError(404, apiErrorCodes.notFound, "Round not found");

/** 400 at `field` when the phone's moment lies more than `MAX_CLOCK_AHEAD_MS` after `now`. */
function assertNotAhead(moment: Date, now: Date, field: string): void {
  if (moment.getTime() - now.getTime() > MAX_CLOCK_AHEAD_MS) {
    throw apiError(400, apiErrorCodes.invalidRequest, `${field} is ahead of the server`, [
      { path: field, message: "Too far ahead of the server's clock" },
    ]);
  }
}

export const roundRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  // A field write, sent through the app's queue: a resend after a lost answer gets the stored
  // round before anything is decided, so it never fails on a membership or clearance lost since.
  app.post(
    "/rounds",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "startRound",
        summary:
          "Start a round on a drain route. Sending the same id again returns the stored round",
        body: startRoundRequestSchema,
        response: {
          200: roundSchema,
          201: roundSchema,
          ...errorResponses(400, 401, 403, 404, 409),
        },
      },
    },
    async (request, reply): Promise<Round> => {
      const actor = request.actor!;
      const { body } = request;
      const stored = await findRound(db, body.id);
      if (stored) {
        if (stored.userId !== actor.userId) throw idInUse();
        return toRound(stored);
      }
      const startedAt = new Date(body.startedAt);
      assertNotAhead(startedAt, actor.now, "startedAt");
      const target = await getRoundTarget(db, body.transectId);
      if (!target) throw apiError(404, apiErrorCodes.notFound, "Transect not found");
      authorize(actor, {
        action: "round.start",
        target: { workingGroupId: target.workingGroupId, organizationId: target.organizationId },
        at: startedAt,
      });
      const result = await startRound(db, {
        id: body.id,
        userId: actor.userId,
        transectId: body.transectId,
        startedAt,
        now: actor.now,
      });
      switch (result.outcome) {
        case "created":
          reply.code(201);
          return toRound(result.round);
        case "existing":
          return toRound(result.round);
        case "id_in_use":
          throw idInUse();
        case "transect_not_found":
          throw apiError(404, apiErrorCodes.notFound, "Transect not found");
        case "transect_not_walkable":
          throw apiError(409, apiErrorCodes.transectNotWalkable, "Not a drain route");
        default: {
          const unreachable: never = result;
          throw new Error(`Unknown outcome ${JSON.stringify(unreachable)}`);
        }
      }
    },
  );

  // Stopping a stopped round answers it with its first `endedAt`.
  app.post(
    "/rounds/:roundId/stop",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "stopRound",
        summary: "Stop one's own round. Stopping it again keeps the first endedAt",
        params: roundParamsSchema,
        body: stopRoundRequestSchema,
        response: { 200: roundSchema, ...errorResponses(400, 401, 404) },
      },
    },
    async (request): Promise<Round> => {
      const actor = request.actor!;
      const stored = await findRound(db, request.params.roundId);
      if (!stored) throw notFound();
      authorize(actor, { action: "round.stop", ownerId: stored.userId });
      if (stored.endedAt) return toRound(stored);
      const endedAt = new Date(request.body.endedAt);
      assertNotAhead(endedAt, actor.now, "endedAt");
      const result = await stopRound(db, {
        roundId: stored.id,
        userId: actor.userId,
        endedAt,
      });
      switch (result.outcome) {
        case "stopped":
        case "unchanged":
          return toRound(result.round);
        case "not_found":
          throw notFound();
        case "invalid_end":
          throw apiError(400, apiErrorCodes.invalidRequest, "endedAt is before the start", [
            { path: "endedAt", message: "Before the round's start" },
          ]);
        default: {
          const unreachable: never = result;
          throw new Error(`Unknown outcome ${JSON.stringify(unreachable)}`);
        }
      }
    },
  );

  app.get(
    "/rounds/:roundId",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "getRound",
        summary: "One's own round with its route, its drains and its checks",
        params: roundParamsSchema,
        response: { 200: roundDetailSchema, ...errorResponses(401, 404) },
      },
    },
    async (request): Promise<RoundDetail> => {
      const detail = await getRoundDetail(db, request.params.roundId);
      if (!detail) throw notFound();
      const { userId, ...rest } = detail;
      authorize(request.actor!, { action: "round.view", ownerId: userId });
      return rest;
    },
  );

  app.get(
    "/me/running-round",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "getRunningRound",
        summary: "One's own running round with its route's name, or null",
        response: { 200: runningRoundResponseSchema, ...errorResponses(401) },
      },
    },
    async (request): Promise<RunningRoundResponse> => ({
      round: await getRunningRound(db, request.actor!.userId),
    }),
  );
};
