import {
  apiErrorCodes,
  gradeSafetyTest,
  MAX_CLOCK_AHEAD_MS,
  passSafetyTestRequestSchema,
  SAFETY_TEST,
  safetyClearanceSchema,
  type SafetyClearance,
} from "@padvinder/contracts";
import {
  findSafetyClearance,
  recordSafetyClearance,
  type Db,
  type SafetyClearanceRecord,
} from "@padvinder/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { apiError, errorResponses } from "../errors";
import { authorize } from "../permissions/rules";

function toSafetyClearance(record: SafetyClearanceRecord): SafetyClearance {
  return {
    id: record.id,
    season: record.season,
    testVersion: record.testVersion,
    passedAt: record.passedAt.toISOString(),
  };
}

const idInUse = () => apiError(409, apiErrorCodes.idInUse, "This id belongs to another clearance");

export const safetyClearanceRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  // Sent directly by the app, not queued: the person must know at once whether they may check
  // drains. The server grades the answers again, so a changed client cannot skip the test.
  app.post(
    "/safety-clearances",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "passSafetyTest",
        summary:
          "Pass the safety test of this season. Sending the same id again returns the stored clearance",
        body: passSafetyTestRequestSchema,
        response: {
          200: safetyClearanceSchema,
          201: safetyClearanceSchema,
          ...errorResponses(400, 401, 409),
        },
      },
    },
    async (request, reply): Promise<SafetyClearance> => {
      const actor = request.actor!;
      authorize(actor, { action: "safetyTest.pass" });
      const { body } = request;
      // A stored ID first: a resend after a lost answer gets the stored clearance, even when its
      // body no longer passes the checks below (a new test version, for one).
      const stored = await findSafetyClearance(db, body.id);
      if (stored) {
        if (stored.userId !== actor.userId) throw idInUse();
        return toSafetyClearance(stored);
      }
      if (body.testVersion !== SAFETY_TEST.version) {
        throw apiError(400, apiErrorCodes.invalidRequest, "Not the current test version", [
          { path: "testVersion", message: "Not the current test version" },
        ]);
      }
      if (!gradeSafetyTest(body.answers).passed) {
        throw apiError(400, apiErrorCodes.invalidRequest, "Not every answer is right", [
          { path: "answers", message: "Not every answer is right" },
        ]);
      }
      const passedAt = new Date(body.passedAt);
      if (passedAt.getTime() - actor.now.getTime() > MAX_CLOCK_AHEAD_MS) {
        throw apiError(400, apiErrorCodes.invalidRequest, "passedAt is ahead of the server", [
          { path: "passedAt", message: "Too far ahead of the server's clock" },
        ]);
      }
      const result = await recordSafetyClearance(db, {
        id: body.id,
        userId: actor.userId,
        testVersion: body.testVersion,
        passedAt,
        now: actor.now,
      });
      switch (result.outcome) {
        case "created":
          reply.code(201);
          return toSafetyClearance(result.clearance);
        case "existing":
          return toSafetyClearance(result.clearance);
        case "id_in_use":
          throw idInUse();
        default: {
          const unreachable: never = result;
          throw new Error(`Unknown outcome ${JSON.stringify(unreachable)}`);
        }
      }
    },
  );
};
