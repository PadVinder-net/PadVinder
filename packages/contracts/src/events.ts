import { z } from "zod";

export const workerHeartbeatEventSchema = z.object({
  type: z.literal("worker-heartbeat"),
  beatAt: z.iso.datetime({ offset: true }),
});
export type WorkerHeartbeatEvent = z.infer<typeof workerHeartbeatEventSchema>;

/** A membership request for the group was created, withdrawn or decided. The app refetches the list. */
export const membershipRequestsChangedEventSchema = z.object({
  type: z.literal("membership-requests-changed"),
  workingGroupId: z.uuid(),
  organizationId: z.uuid(),
});
export type MembershipRequestsChangedEvent = z.infer<typeof membershipRequestsChangedEventSchema>;

/**
 * The user's memberships, roles or requests changed. The app refetches `/api/me`; the stream
 * reloads the connection's rights before it passes the event on.
 */
export const accessChangedEventSchema = z.object({
  type: z.literal("access-changed"),
  userId: z.uuid(),
});
export type AccessChangedEvent = z.infer<typeof accessChangedEventSchema>;

/** The drains of the organization changed (an import was applied). The apps refetch the drains. */
export const drainsChangedEventSchema = z.object({
  type: z.literal("drains-changed"),
  organizationId: z.uuid(),
});
export type DrainsChangedEvent = z.infer<typeof drainsChangedEventSchema>;

/** The transects of the organization changed. The apps refetch the transects. */
export const transectsChangedEventSchema = z.object({
  type: z.literal("transects-changed"),
  organizationId: z.uuid(),
});
export type TransectsChangedEvent = z.infer<typeof transectsChangedEventSchema>;

/** A round on the transect started or ended. The apps refetch the route's running rounds. */
export const roundsChangedEventSchema = z.object({
  type: z.literal("rounds-changed"),
  organizationId: z.uuid(),
  transectId: z.uuid(),
});
export type RoundsChangedEvent = z.infer<typeof roundsChangedEventSchema>;

/** A drain check was made or changed. The apps refetch the status of the drain. */
export const drainChecksChangedEventSchema = z.object({
  type: z.literal("drain-checks-changed"),
  organizationId: z.uuid(),
  drainId: z.uuid(),
});
export type DrainChecksChangedEvent = z.infer<typeof drainChecksChangedEventSchema>;

/**
 * Everything the live stream (`/api/events`) can carry. To add an event, add a member here: its
 * `type` is the SSE event name. Declare its audience in `liveEventAudiences` and give it the IDs
 * that audience needs: an event for `user` carries `userId`; for `working-group-coordinators`
 * and `working-group-members` `workingGroupId` and `organizationId`; for `organization`
 * `organizationId`. Events carry IDs only, never records or names.
 */
export const liveEventSchema = z.discriminatedUnion("type", [
  workerHeartbeatEventSchema,
  membershipRequestsChangedEventSchema,
  accessChangedEventSchema,
  drainsChangedEventSchema,
  transectsChangedEventSchema,
  roundsChangedEventSchema,
  drainChecksChangedEventSchema,
]);
export type LiveEvent = z.infer<typeof liveEventSchema>;
export type LiveEventType = LiveEvent["type"];

/** The `type` of every union member, for the client to register one listener each. */
export const LIVE_EVENT_TYPES: readonly LiveEventType[] = liveEventSchema.options.map(
  (option) => option.shape.type.value,
);

/**
 * Who receives an event. Platform admins receive every event except those for `user`: an event
 * addressed to one person reaches only that person.
 */
export type LiveEventAudience =
  | "user"
  | "working-group-coordinators"
  | "working-group-members"
  | "organization"
  | "platform-admins";

/**
 * The audience of each event type. Complete: a type added to the union without an audience is a
 * type error here, so no event goes out without a decision about who receives it.
 */
export const liveEventAudiences: Record<LiveEventType, LiveEventAudience> = {
  "worker-heartbeat": "platform-admins",
  "membership-requests-changed": "working-group-coordinators",
  "access-changed": "user",
  "drains-changed": "organization",
  "transects-changed": "organization",
  "rounds-changed": "organization",
  "drain-checks-changed": "organization",
};
