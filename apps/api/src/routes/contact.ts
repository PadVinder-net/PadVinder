import { contactResponseSchema, type ContactResponse } from "@padvinder/contracts";
import { listContactLinks, type Db } from "@padvinder/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { errorResponses } from "../errors";
import { decide } from "../permissions/rules";

/** The links of the person's own organizations and working groups, for Meer in the app. */
export const contactRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  app.get(
    "/contact",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "getContact",
        summary: "The website and WhatsApp links of the person's organizations and working groups",
        response: { 200: contactResponseSchema, ...errorResponses(401) },
      },
    },
    async (request): Promise<ContactResponse> => {
      const actor = request.actor!;
      // Not `effectiveActor`: no admin power is involved, so an unconfirmed admin gets the same.
      const candidates = new Set([
        ...actor.memberships.map((m) => m.organizationId),
        ...actor.adminOfOrganizationIds,
      ]);
      const organizationIds = [...candidates].filter(
        (organizationId) =>
          decide(actor, { action: "contact.view", target: { organizationId } }) === "allowed",
      );
      const workingGroupIds = actor.memberships
        .filter((m) => organizationIds.includes(m.organizationId))
        .map((m) => m.workingGroupId);
      return {
        organizations: await listContactLinks(db, { organizationIds, workingGroupIds }),
      };
    },
  );
};
