import { apiErrorCodes, seasonOf } from "@padvinder/contracts";
import { apiError } from "../errors";
import type { Actor } from "./actor";
import { confirmationOf, hasAdminRole, withoutAdminRoles } from "./confirmation";

/**
 * The permission rules, as pure functions. Routes never compare roles themselves: they call
 * `authorize` (or `decide`) with what they want to do.
 */

export type WorkingGroupTarget = { workingGroupId: string; organizationId: string };

export type OrganizationTarget = { organizationId: string };

export type Relation =
  | "platformAdmin"
  | "organizationAdmin"
  | "coordinator"
  | "volunteer"
  | "outsider";

export type Permission =
  | { action: "system.viewDatabaseDetails" }
  | { action: "system.triggerTestError" }
  | { action: "platform.manageSpecies" }
  | { action: "platform.manageOrganizations" }
  | { action: "platform.managePlatformAdmins" }
  | { action: "platform.listPlatformAdmins" }
  | { action: "platform.deleteAccounts" }
  | { action: "platform.lookUpAccounts" }
  | { action: "admin.listAdministered" }
  | { action: "organization.view"; target: OrganizationTarget }
  | { action: "organization.readAuditLog"; target: OrganizationTarget }
  | { action: "organization.changeContact"; target: OrganizationTarget }
  | { action: "organization.rename"; target: OrganizationTarget }
  | { action: "organization.manageAdmins"; target: OrganizationTarget }
  | { action: "organization.createWorkingGroup"; target: OrganizationTarget }
  | { action: "drain.view"; target: OrganizationTarget }
  | { action: "drain.import"; target: OrganizationTarget; apply: boolean }
  | { action: "drain.download"; target: OrganizationTarget }
  | { action: "streetNetwork.view"; target: OrganizationTarget }
  | { action: "transect.view"; target: OrganizationTarget }
  /** Read the links of one's own organization and working groups. */
  | { action: "contact.view"; target: OrganizationTarget }
  /** Start a round on a transect: its working group; `at` is the round's `startedAt`. */
  | { action: "round.start"; target: WorkingGroupTarget; at: Date }
  /** Stop or read one's own round: `ownerId` is the user who started it. */
  | { action: "round.stop" | "round.view"; ownerId: string }
  /** Record a drain check: the drain's organization; `at` is the check's `observedAt`. */
  | { action: "drainCheck.record"; target: OrganizationTarget; at: Date }
  /** Change or remove one's own drain check: `ownerId` is the user who made it. */
  | { action: "drainCheck.change"; ownerId: string }
  | { action: "safetyTest.pass" }
  /** The list of a drain's checks, for the portal: the drain's organization. */
  | { action: "drainCheck.list"; target: OrganizationTarget }
  /** The list of a route's rounds, for the portal: the route's organization. */
  | { action: "round.list"; target: OrganizationTarget }
  | { action: "transect.create"; target: WorkingGroupTarget }
  | {
      action: "transect.update";
      target: WorkingGroupTarget;
      /** The working group the transect moves to, in the same organization. */
      moveTo?: WorkingGroupTarget;
    }
  | {
      action: "organization.resetAdminPasskeys";
      target: OrganizationTarget;
      subjectIsPlatformAdmin: boolean;
    }
  | { action: "platform.resetPlatformAdminPasskeys" }
  | { action: "passkeys.listOwn" }
  | { action: "passkeys.removeOwn" }
  | { action: "passkeys.add"; hasPasskey: boolean }
  | { action: "workingGroup.manage"; target: WorkingGroupTarget }
  | { action: "workingGroup.setCoordinator"; target: WorkingGroupTarget }
  | { action: "workingGroup.listMembers"; target: WorkingGroupTarget }
  | { action: "workingGroup.viewMemberContact"; target: WorkingGroupTarget }
  | { action: "workingGroup.reviewRequests"; target: WorkingGroupTarget }
  | { action: "workingGroup.addMembers"; target: WorkingGroupTarget }
  | {
      action: "workingGroup.removeMember";
      target: WorkingGroupTarget;
      memberIsCoordinator: boolean;
    };

/**
 * `hidden` is answered as 404, `forbidden` as 403 `not_allowed`, `confirm` as 403
 * `passkey_required`: the roles allow it, only a passkey confirmation is missing. `safetyTest` as
 * 403 `safety_test_required`: the roles allow it, only the safety clearance of the action's
 * season is missing.
 */
export type Decision = "allowed" | "forbidden" | "hidden" | "confirm" | "safetyTest";

/**
 * The confirmation an action needs: `recent` (10 minutes), `confirmed` (24 hours) or none. An
 * exhaustive switch, so a new permission must say. Only asked once the roles allow the action.
 */
export function requiredConfirmation(permission: Permission): "none" | "confirmed" | "recent" {
  switch (permission.action) {
    case "platform.deleteAccounts":
    case "platform.managePlatformAdmins":
    case "organization.manageAdmins":
    case "platform.manageOrganizations":
    case "passkeys.removeOwn":
    case "organization.resetAdminPasskeys":
    case "platform.resetPlatformAdminPasskeys":
      return "recent";
    case "passkeys.add":
      return permission.hasPasskey ? "recent" : "none";
    case "drain.import":
      return permission.apply ? "recent" : "confirmed";
    case "drain.view":
    case "transect.view":
      // The maintainer decided on 1 December 2026: a passkey is unnecessary for viewing routes and drains.
      return "none";
    case "round.start":
    case "round.stop":
    case "round.view":
    case "drainCheck.record":
    case "drainCheck.change":
    case "safetyTest.pass":
    case "drainCheck.list":
    case "round.list":
      // Field actions: an admin walking a route needs no passkey, as viewing drains needs none.
      return "none";
    case "contact.view":
      // Seeing your own organization's links is not admin power.
      return "none";
    case "drain.download":
    case "streetNetwork.view":
    case "transect.create":
    case "transect.update":
      return "confirmed";
    case "passkeys.listOwn":
    case "system.viewDatabaseDetails":
    case "system.triggerTestError":
    case "platform.manageSpecies":
    case "platform.listPlatformAdmins":
    case "platform.lookUpAccounts":
    case "admin.listAdministered":
    case "organization.view":
    case "organization.readAuditLog":
    case "organization.changeContact":
    case "organization.rename":
    case "organization.createWorkingGroup":
    case "workingGroup.manage":
    case "workingGroup.setCoordinator":
    case "workingGroup.listMembers":
    case "workingGroup.viewMemberContact":
    case "workingGroup.reviewRequests":
    case "workingGroup.addMembers":
    case "workingGroup.removeMember":
      return "confirmed";
    default: {
      const unreachable: never = permission;
      throw new Error(`No confirmation rule for ${JSON.stringify(unreachable)}`);
    }
  }
}

/** The strongest relation the actor has to a working group. */
export function relationTo(actor: Actor, target: WorkingGroupTarget): Relation {
  if (actor.isPlatformAdmin) return "platformAdmin";
  if (actor.adminOfOrganizationIds.includes(target.organizationId)) return "organizationAdmin";
  return groupMembershipRelationTo(actor, target);
}

/** The actor's membership of a working group alone, without any admin role. */
function groupMembershipRelationTo(
  actor: Actor,
  target: WorkingGroupTarget,
): "coordinator" | "volunteer" | "outsider" {
  const membership = actor.memberships.find(
    (m) => m.workingGroupId === target.workingGroupId && m.organizationId === target.organizationId,
  );
  if (!membership) return "outsider";
  return membership.isCoordinator ? "coordinator" : "volunteer";
}

/** The actor's relation to an organization. Members of its working groups are outsiders to it. */
export function organizationRelationTo(
  actor: Actor,
  target: OrganizationTarget,
): "platformAdmin" | "organizationAdmin" | "outsider" {
  if (actor.isPlatformAdmin) return "platformAdmin";
  if (actor.adminOfOrganizationIds.includes(target.organizationId)) return "organizationAdmin";
  return "outsider";
}

/** The strongest relation the actor has to an organization, counting memberships of its active working groups. */
export function memberRelationTo(
  actor: Actor,
  target: OrganizationTarget,
): "platformAdmin" | "organizationAdmin" | "coordinator" | "volunteer" | "outsider" {
  const admin = organizationRelationTo(actor, target);
  if (admin !== "outsider") return admin;
  return membershipRelationTo(actor, target);
}

/** The actor's memberships of an organization's active working groups alone, without any admin role. */
function membershipRelationTo(
  actor: Actor,
  target: OrganizationTarget,
): "coordinator" | "volunteer" | "outsider" {
  const inOrganization = actor.memberships.filter(
    (m) => m.organizationId === target.organizationId,
  );
  if (inOrganization.some((m) => m.isCoordinator)) return "coordinator";
  return inOrganization.length > 0 ? "volunteer" : "outsider";
}

/**
 * The actor's relation to an organization for work in the field (rounds, drain checks, names):
 * `memberRelationTo` without the platform admin flag, which gives nothing there. Only a
 * membership of an active working group or an admin row counts.
 */
export function fieldRelationTo(
  actor: Actor,
  target: OrganizationTarget,
): "organizationAdmin" | "coordinator" | "volunteer" | "outsider" {
  if (actor.adminOfOrganizationIds.includes(target.organizationId)) return "organizationAdmin";
  return membershipRelationTo(actor, target);
}

/** The actions that need a safety clearance for the season of their `at`, once the roles allow them. */
function needsSafetyClearance(
  permission: Permission,
): permission is Extract<Permission, { action: "round.start" | "drainCheck.record" }> {
  return permission.action === "round.start" || permission.action === "drainCheck.record";
}

const staff: readonly Relation[] = ["platformAdmin", "organizationAdmin", "coordinator"];

/** By role alone, before any confirmation window. */
function decideByRoles(
  actor: Actor,
  permission: Permission,
): Exclude<Decision, "confirm" | "safetyTest"> {
  switch (permission.action) {
    case "admin.listAdministered":
    case "safetyTest.pass":
      return "allowed";
    case "round.stop":
    case "round.view":
    case "drainCheck.change":
      // Someone else's round or check is not theirs to see.
      return actor.userId === permission.ownerId ? "allowed" : "hidden";
    case "round.start": {
      const relation = fieldRelationTo(actor, permission.target);
      if (relation === "outsider") return "hidden";
      if (relation === "organizationAdmin") return "allowed";
      return groupMembershipRelationTo(actor, permission.target) === "outsider"
        ? "forbidden"
        : "allowed";
    }
    case "drainCheck.record":
    case "contact.view":
      return fieldRelationTo(actor, permission.target) === "outsider" ? "hidden" : "allowed";
    case "drainCheck.list":
    case "round.list": {
      // The maintainer decided on 10 December 2026 (issue #92): a route's rounds, like a drain's
      // checks, for coordinators and admins only.
      const relation = memberRelationTo(actor, permission.target);
      if (relation === "outsider") return "hidden";
      return relation === "volunteer" ? "forbidden" : "allowed";
    }
    case "passkeys.listOwn":
    case "passkeys.removeOwn":
    case "passkeys.add":
      return hasAdminRole(actor) ? "allowed" : "forbidden";
    case "platform.resetPlatformAdminPasskeys":
      return actor.isPlatformAdmin ? "allowed" : "forbidden";
    case "organization.resetAdminPasskeys": {
      const relation = organizationRelationTo(actor, permission.target);
      if (relation === "outsider") return "hidden";
      if (relation === "platformAdmin") return "allowed";
      return permission.subjectIsPlatformAdmin ? "forbidden" : "allowed";
    }
    default:
      break;
  }
  // Platform-wide: no target, and never `hidden` (the species list is not secret).
  if (
    permission.action === "system.viewDatabaseDetails" ||
    permission.action === "system.triggerTestError" ||
    permission.action === "platform.manageSpecies" ||
    permission.action === "platform.manageOrganizations" ||
    permission.action === "platform.managePlatformAdmins" ||
    permission.action === "platform.listPlatformAdmins" ||
    permission.action === "platform.deleteAccounts" ||
    permission.action === "platform.lookUpAccounts"
  ) {
    return actor.isPlatformAdmin ? "allowed" : "forbidden";
  }
  switch (permission.action) {
    case "organization.view":
    case "organization.readAuditLog":
    case "organization.changeContact":
    case "organization.createWorkingGroup":
    case "organization.rename":
    case "organization.manageAdmins": {
      const relation = organizationRelationTo(actor, permission.target);
      if (relation === "outsider") return "hidden";
      if (relation === "platformAdmin") return "allowed";
      switch (permission.action) {
        case "organization.view":
        case "organization.readAuditLog":
        case "organization.changeContact":
        case "organization.createWorkingGroup":
          return "allowed";
        case "organization.rename":
        case "organization.manageAdmins":
          return "forbidden";
        default: {
          // A new organization action without a rule is a type error here, never a silent "allowed".
          const unreachable: never = permission;
          throw new Error(`No rule for ${JSON.stringify(unreachable)}`);
        }
      }
    }
    case "drain.view":
    case "drain.import":
    case "drain.download":
    case "streetNetwork.view": {
      const relation = memberRelationTo(actor, permission.target);
      if (relation === "outsider") return "hidden";
      const isAdmin = relation === "platformAdmin" || relation === "organizationAdmin";
      switch (permission.action) {
        case "drain.view":
          return "allowed";
        case "drain.import":
        case "drain.download":
          return isAdmin ? "allowed" : "forbidden";
        case "streetNetwork.view":
          return isAdmin || relation === "coordinator" ? "allowed" : "forbidden";
        default: {
          const unreachable: never = permission;
          throw new Error(`No rule for ${JSON.stringify(unreachable)}`);
        }
      }
    }
    case "transect.view":
      return memberRelationTo(actor, permission.target) === "outsider" ? "hidden" : "allowed";
    case "transect.create":
    case "transect.update": {
      const organization = memberRelationTo(actor, {
        organizationId: permission.target.organizationId,
      });
      if (organization === "outsider") return "hidden";
      if (organization === "platformAdmin" || organization === "organizationAdmin") {
        return "allowed";
      }
      const moveTo = permission.action === "transect.update" ? permission.moveTo : undefined;
      return relationTo(actor, permission.target) === "coordinator" &&
        (!moveTo || relationTo(actor, moveTo) === "coordinator")
        ? "allowed"
        : "forbidden";
    }
    default:
      break;
  }
  const relation = relationTo(actor, permission.target);
  if (relation === "outsider") return "hidden";
  switch (permission.action) {
    case "workingGroup.listMembers":
      return "allowed";
    case "workingGroup.manage":
    case "workingGroup.setCoordinator":
      return relation === "platformAdmin" || relation === "organizationAdmin"
        ? "allowed"
        : "forbidden";
    case "workingGroup.viewMemberContact":
    case "workingGroup.reviewRequests":
    case "workingGroup.addMembers":
      return staff.includes(relation) ? "allowed" : "forbidden";
    case "workingGroup.removeMember":
      if (relation === "coordinator") {
        return permission.memberIsCoordinator ? "forbidden" : "allowed";
      }
      return staff.includes(relation) ? "allowed" : "forbidden";
    default: {
      // Adding a Permission without a rule is a type error here, never a silent "allowed".
      const unreachable: never = permission;
      throw new Error(`No rule for ${JSON.stringify(unreachable)}`);
    }
  }
}

export function decide(actor: Actor, permission: Permission): Decision {
  // Roles first: whatever is not allowed stays as it is, so an unconfirmed admin keeps the 404
  // for another organization.
  const full = decideByRoles(actor, permission);
  if (full !== "allowed") return full;
  // Then the safety clearance, for the season of the action, not of its arrival (the maintainer,
  // 3 December 2026): a check made on 31 October and sent on 1 November counts under the
  // clearance of the season it was made in.
  if (
    needsSafetyClearance(permission) &&
    !actor.safetyClearanceSeasons.includes(seasonOf(permission.at))
  ) {
    return "safetyTest";
  }
  const needed = requiredConfirmation(permission);
  if (needed !== "none") {
    const confirmation = confirmationOf(actor);
    if (confirmation === "recent" || (needed === "confirmed" && confirmation === "confirmed")) {
      return "allowed";
    }
  } else {
    return "allowed";
  }
  // Not confirmed enough. The list of what an admin administers is the one action where the
  // admin role alone is enough to ask.
  if (permission.action === "admin.listAdministered") {
    return hasAdminRole(actor) ? "confirm" : "allowed";
  }
  // Decide again without the admin roles: what the person is besides admin (a coordinator of
  // the group) needs no passkey.
  return decideByRoles(withoutAdminRoles(actor), permission) === "allowed" ? "allowed" : "confirm";
}

export function authorize(actor: Actor, permission: Permission): void {
  const decision = decide(actor, permission);
  if (decision === "hidden") throw apiError(404, apiErrorCodes.notFound, "Not found");
  if (decision === "forbidden") throw apiError(403, apiErrorCodes.notAllowed, "Not allowed");
  if (decision === "confirm") {
    throw apiError(403, apiErrorCodes.passkeyRequired, "Confirm with a passkey first");
  }
  if (decision === "safetyTest") {
    throw apiError(403, apiErrorCodes.safetyTestRequired, "Pass this season's safety test first");
  }
}
