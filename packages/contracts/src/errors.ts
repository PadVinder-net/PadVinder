import { z } from "zod";

/** The stable identifiers in `ApiError.code`. The apps choose their Dutch text from these. */
export const apiErrorCodes = {
  invalidRequest: "invalid_request",
  notLoggedIn: "not_logged_in",
  notAllowed: "not_allowed",
  notFound: "not_found",
  /** Only a passkey confirmation is missing (admin actions). */
  passkeyRequired: "passkey_required",
  /** An account holds at most ten passkeys. */
  tooManyPasskeys: "too_many_passkeys",
  originNotAllowed: "origin_not_allowed",
  tooManyRequests: "too_many_requests",
  /** The client-generated ID belongs to a record of someone else. */
  idInUse: "id_in_use",
  alreadyMember: "already_member",
  alreadyRequested: "already_requested",
  alreadyDecided: "already_decided",
  /** The membership changed (made coordinator, or no longer) while the request was being handled. */
  membershipChanged: "membership_changed",
  /** The user is the only platform admin, so they cannot delete their account. */
  lastPlatformAdmin: "last_platform_admin",
  /** The change would leave an active working group without a coordinator. */
  lastCoordinator: "last_coordinator",
  /** The change would leave an organization without an admin. */
  lastOrganizationAdmin: "last_organization_admin",
  /** A working group without a coordinator cannot be switched on. */
  noCoordinator: "no_coordinator",
  /** The person named as first coordinator has a profile outside the organization. */
  personOutsideOrganization: "person_outside_organization",
  /** Another species has this name (`issues[0].path` says which field). */
  nameTaken: "name_taken",
  /** A list of more than `MAX_ADDRESSES_PER_REQUEST` addresses. */
  tooManyAddresses: "too_many_addresses",
  /** The user added or invited too many people in 24 hours. */
  tooManyAdditions: "too_many_additions",
  /** A platform admin's own account: deleted in the app, which also ends the session. */
  ownAccount: "own_account",
  /** The Sentry tunnel could not reach Sentry, or Sentry failed. Only the browser SDK reads it. */
  sentryUnavailable: "sentry_unavailable",
  /** Sentry could not be reached or refused a problem report: the user can send it again. */
  reportNotSent: "report_not_sent",
  /** The user sent more problem reports in the last hour than the limit allows. */
  tooManyReports: "too_many_reports",
  /** The uploaded drain file cannot be read (`issues` say which rows). */
  invalidDrainFile: "invalid_drain_file",
  /** The file names no coordinate system and the form did not give one. */
  coordinateSystemRequired: "coordinate_system_required",
  /** The drains changed since the overview was made: make a new import. */
  importOutdated: "import_outdated",
  /** The overview is not ready yet (or failed), so it cannot be applied. */
  importNotReady: "import_not_ready",
  /** The import is applied, discarded or expired. */
  importClosed: "import_closed",
  /** The transect changed since it was opened (`updatedAt`); nothing was saved. */
  transectChanged: "transect_changed",
  /** A drain of the route is more than 15 m from its line; `issues` name each one. */
  drainNotAlongLine: "drain_not_along_line",
  /** Checking drains needs a safety test passed in the season of the action. */
  safetyTestRequired: "safety_test_required",
  /** The transect is not a drain route (its kind is not `drain`). */
  transectNotWalkable: "transect_not_walkable",
  /** The round is not known (yet); the app's queue retries. */
  roundUnknown: "round_unknown",
  /** The check can no longer be changed (24 hours passed). */
  checkLocked: "check_locked",
  /** Answered by the static maintenance site (infra/alwaysdata/maintenance), never by the API. */
  maintenance: "maintenance",
  internalError: "internal_error",
} as const;
export type ApiErrorCode = (typeof apiErrorCodes)[keyof typeof apiErrorCodes];

/** Fastify's `statusCode`, `error` and `message`, plus `code`. `message` is for developers. */
export const apiErrorSchema = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
    code: z.string(),
    issues: z
      .array(z.object({ path: z.string(), message: z.string(), code: z.string().optional() }))
      .optional(),
  })
  .meta({ id: "ApiError" });
export type ApiErrorBody = z.infer<typeof apiErrorSchema>;
