import {
  seasonOf,
  apiErrorCodes,
  memberSchema,
  updateMembershipRequestSchema,
  type Member,
} from "@padvinder/contracts";
import { getMember, getMembership, removeMembership, setCoordinator, type Db } from "@padvinder/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { mapAdminErrors } from "../admin-errors";
import { apiError, errorResponses } from "../errors";
import { authorize } from "../permissions/rules";

const paramsSchema = z.object({ membershipId: z.uuid() });

/**
 * An error described without personal data: its class and, for a PostgreSQL error (also when
 * Drizzle wrapped it in a cause), the SQLSTATE code. Never the message, which can hold values
 * such as an address.
 */
export function describeDatabaseError(error: unknown): { type: string; code?: string } {
  if (!(error instanceof Error)) return { type: typeof error };
  for (let e: unknown = error, depth = 0; e instanceof Error && depth < 5; e = e.cause, depth++) {
    const { code } = e as { code?: unknown };
    if (typeof code === "string") return { type: error.name, code };
  }
  return { type: error.name };
}

export const membershipRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  app.delete(
    "/memberships/:membershipId",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "removeMembership",
        summary:
          "Remove a member from a working group. A coordinator may not remove a coordinator, and the last coordinator of an active group stays",
        params: paramsSchema,
        response: { 204: z.null(), ...errorResponses(400, 401, 403, 404, 409) },
      },
    },
    async (request, reply) => {
      const membership = await getMembership(db, request.params.membershipId);
      if (!membership) throw apiError(404, apiErrorCodes.notFound, "Not found");
      authorize(request.actor!, {
        action: "workingGroup.removeMember",
        target: {
          workingGroupId: membership.workingGroupId,
          organizationId: membership.organizationId,
        },
        memberIsCoordinator: membership.isCoordinator,
      });
      // The decision was made on this flag; the delete only goes through while it still holds.
      const result = await removeMembership(db, {
        membershipId: membership.membershipId,
        removedBy: request.actor!.userId,
        expectedIsCoordinator: membership.isCoordinator,
      });
      switch (result.outcome) {
        case "removed":
          if (result.accountDeleted) {
            request.log.info({ userId: membership.userId }, "Account deleted");
          }
          // The removal stands; only deleting the removed person's unused account failed.
          if ("cleanupError" in result) {
            request.log.warn(
              { cleanupError: describeDatabaseError(result.cleanupError) },
              "Deleting an unused account after a removal failed",
            );
          }
          return reply.code(204).send(null);
        case "not_found":
          throw apiError(404, apiErrorCodes.notFound, "Not found");
        case "coordinator_changed":
          throw apiError(409, apiErrorCodes.membershipChanged, "The membership changed");
        case "last_coordinator":
          throw apiError(
            409,
            apiErrorCodes.lastCoordinator,
            "The member is the last coordinator of an active working group",
          );
        default: {
          const unreachable: never = result;
          throw new Error(`Unknown outcome ${JSON.stringify(unreachable)}`);
        }
      }
    },
  );

  app.patch(
    "/memberships/:membershipId",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "updateMembership",
        summary:
          "Make a member coordinator or a plain volunteer (admins of the organization and platform admins). The last coordinator of an active group stays",
        params: paramsSchema,
        body: updateMembershipRequestSchema,
        response: { 200: memberSchema, ...errorResponses(400, 401, 403, 404, 409) },
      },
    },
    async (request): Promise<Member> => {
      const actor = request.actor!;
      const membership = await getMembership(db, request.params.membershipId);
      if (!membership) throw apiError(404, apiErrorCodes.notFound, "Not found");
      authorize(actor, {
        action: "workingGroup.setCoordinator",
        target: {
          workingGroupId: membership.workingGroupId,
          organizationId: membership.organizationId,
        },
      });
      await mapAdminErrors(() =>
        setCoordinator(
          db,
          { membershipId: membership.membershipId, isCoordinator: request.body.isCoordinator },
          { kind: "user", userId: actor.userId },
        ),
      );
      const member = await getMember(db, membership.membershipId, {
        season: seasonOf(actor.now),
      });
      if (!member) throw apiError(404, apiErrorCodes.notFound, "Not found");
      return member;
    },
  );
};
