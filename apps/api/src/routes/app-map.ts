import { appMapResponseSchema, type AppMap } from "@padvinder/contracts";
import { appMapOrganizationIds, getAppMap, type Db } from "@padvinder/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { errorResponses } from "../errors";
import { effectiveActor } from "../permissions/confirmation";
import { decide } from "../permissions/rules";

/** What the app's map shows: the drains and routes of the organizations the person belongs to. */
export const appMapRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  app.get(
    "/map",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "getAppMap",
        summary:
          "The drains and routes of the organizations the person belongs to, for the app's map",
        response: { 200: appMapResponseSchema, ...errorResponses(401) },
      },
    },
    async (request): Promise<AppMap> => {
      const actor = request.actor!;
      // Not `admin.listAdministered`: viewing drains and transects needs no passkey, so an
      // unconfirmed admin gets the same answer as a confirmed one. The organizations come from the
      // memberships and admin rows, never from the platform admin flag; `decide` is a guard here
      // (always `allowed` for them by the rules), not a filter that is expected to act.
      const organizationIds = appMapOrganizationIds(actor).filter(
        (organizationId) =>
          decide(actor, { action: "drain.view", target: { organizationId } }) === "allowed" &&
          decide(actor, { action: "transect.view", target: { organizationId } }) === "allowed",
      );
      // Names follow what the person may see without the admin power a passkey confirms.
      return getAppMap(db, {
        access: actor,
        organizationIds,
        userId: actor.userId,
        viewer: effectiveActor(actor),
        now: actor.now,
      });
    },
  );
};
