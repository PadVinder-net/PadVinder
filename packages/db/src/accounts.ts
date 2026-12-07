import {
  DELETED_ACCOUNT_EMAIL_DOMAIN,
  type AccountDeletionBlocker,
  type AccountSummary,
  DELETED_ACCOUNT_NAME,
} from "@padvinder/contracts";
import { and, asc, eq, gt, inArray, isNull, min } from "drizzle-orm";
import {
  countCoordinators,
  countOrganizationAdmins,
  hasOtherPlatformAdmin,
  lockOrganization,
  lockPlatformAdmins,
  lockWorkingGroup,
} from "./admin";
import { recordAudit, type AuditActor } from "./audit-log";
import type { Db, DbTransaction } from "./client";
import { lockMembershipRequestsOfUser } from "./membership-requests";
import { notifyAccessChanged, notifyMembershipRequestsChanged } from "./notifications";
import { userHasLoggedIn } from "./users";
import {
  accounts,
  auditLogEntries,
  loginCodeRequests,
  membershipRequests,
  organizationAdmins,
  organizations,
  passkeys,
  sessions,
  users,
  verifications,
  workingGroupMemberships,
  workingGroups,
} from "./schema";
import { dutchOrder } from "./sql";

export { DELETED_ACCOUNT_NAME };

/**
 * The address a deleted account gets in place of its own: unique (the id is), never shown, and
 * undeliverable (`.invalid` is reserved, RFC 2606). The old address is free for a new account.
 */
export function deletedAccountEmail(userId: string): string {
  return `deleted-${userId}@${DELETED_ACCOUNT_EMAIL_DOMAIN}`;
}

/**
 * Better Auth's email OTP plugin stores a code under `<type>-otp-<email>` (1.7.27,
 * `toOTPIdentifier`). We only let it make `sign-in` codes; the other types are removed as well,
 * in case one was ever stored.
 */
const OTP_TYPES = ["sign-in", "email-verification", "forget-password"] as const;

export type DeleteAccountResult =
  /** `kept`: only with `onlyIfUnused`, for an account that is in use. */
  | { outcome: "deleted" | "not_found" | "last_platform_admin" | "kept" }
  | { outcome: "blocked"; blockers: AccountDeletionBlocker[] };

/** The locks `deleteAccount` holds on the organizations and working groups of the user. */
type HeldLocks = { organizationIds: Set<string>; workingGroupIds: Set<string> };

/**
 * Locks the organizations the user administers, then the working groups the user is a member of,
 * each in the order of their IDs, skipping those in `held`. Every function that removes an admin
 * row or a membership, or clears the coordinator flag, takes the same lock first, so none of them
 * can change the count between `findBlockers` and the commit.
 */
async function lockRolesOfUser(tx: DbTransaction, userId: string, held: HeldLocks) {
  const adminRows = await tx
    .select({ organizationId: organizationAdmins.organizationId })
    .from(organizationAdmins)
    .where(eq(organizationAdmins.userId, userId));
  const membershipRows = await tx
    .select({ workingGroupId: workingGroupMemberships.workingGroupId })
    .from(workingGroupMemberships)
    .where(eq(workingGroupMemberships.userId, userId));
  const organizationIds = adminRows.map((row) => row.organizationId);
  const workingGroupIds = membershipRows.map((row) => row.workingGroupId);
  for (const id of [...new Set(organizationIds)]
    .filter((id) => !held.organizationIds.has(id))
    .sort()) {
    await lockOrganization(tx, id);
    held.organizationIds.add(id);
  }
  for (const id of [...new Set(workingGroupIds)]
    .filter((id) => !held.workingGroupIds.has(id))
    .sort()) {
    await lockWorkingGroup(tx, id);
    held.workingGroupIds.add(id);
  }
}

/**
 * One blocker per active working group the user is the only coordinator of, then one per
 * organization the user is the only admin of; each sorted by name in Dutch order. Read under the
 * locks of `lockRolesOfUser`. A coordinator or admin who never logged in counts.
 */
async function findBlockerIds(
  tx: DbTransaction,
  userId: string,
): Promise<{ workingGroupIds: string[]; organizationIds: string[] }> {
  const coordinated = await tx
    .select({ workingGroupId: workingGroupMemberships.workingGroupId })
    .from(workingGroupMemberships)
    .innerJoin(workingGroups, eq(workingGroups.id, workingGroupMemberships.workingGroupId))
    .where(
      and(
        eq(workingGroupMemberships.userId, userId),
        eq(workingGroupMemberships.isCoordinator, true),
        eq(workingGroups.active, true),
      ),
    );
  const onlyCoordinatorOf: string[] = [];
  for (const { workingGroupId } of coordinated) {
    if ((await countCoordinators(tx, workingGroupId)) < 2) onlyCoordinatorOf.push(workingGroupId);
  }
  const administered = await tx
    .select({ organizationId: organizationAdmins.organizationId })
    .from(organizationAdmins)
    .where(eq(organizationAdmins.userId, userId));
  const onlyAdminOf: string[] = [];
  for (const { organizationId } of administered) {
    if ((await countOrganizationAdmins(tx, organizationId)) < 2) onlyAdminOf.push(organizationId);
  }
  return { workingGroupIds: onlyCoordinatorOf, organizationIds: onlyAdminOf };
}

/**
 * The IDs behind the blockers of a deletion, for the administration tool, which names IDs
 * where the API names working groups. Read without locks: it only explains a refusal.
 */
export async function listBlockerIds(db: Db, userId: string) {
  return db.transaction((tx) => findBlockerIds(tx, userId));
}

async function findBlockers(tx: DbTransaction, userId: string): Promise<AccountDeletionBlocker[]> {
  const { workingGroupIds: onlyCoordinatorOf, organizationIds: onlyAdminOf } = await findBlockerIds(
    tx,
    userId,
  );

  const groupBlockers =
    onlyCoordinatorOf.length === 0
      ? []
      : await tx
          .select({
            workingGroupName: workingGroups.name,
            organizationName: organizations.name,
            contactEmail: organizations.contactEmail,
          })
          .from(workingGroups)
          .innerJoin(organizations, eq(organizations.id, workingGroups.organizationId))
          .where(inArray(workingGroups.id, onlyCoordinatorOf))
          .orderBy(
            dutchOrder(workingGroups.name),
            dutchOrder(organizations.name),
            asc(workingGroups.id),
          );
  const organizationBlockers =
    onlyAdminOf.length === 0
      ? []
      : await tx
          .select({
            organizationName: organizations.name,
            contactEmail: organizations.contactEmail,
          })
          .from(organizations)
          .where(inArray(organizations.id, onlyAdminOf))
          .orderBy(dutchOrder(organizations.name), asc(organizations.id));
  return [
    ...groupBlockers.map((row) => ({ role: "coordinator" as const, ...row })),
    ...organizationBlockers.map((row) => ({
      role: "organizationAdmin" as const,
      workingGroupName: null,
      ...row,
    })),
  ];
}

/**
 * Whether the account has logged in (or is logging in for the first time), or has a membership, an admin row, a pending request or the
 * platform admin flag. Read under the locks of `deleteAccount`.
 */
async function isInUse(
  tx: DbTransaction,
  userId: string,
  user: { isPlatformAdmin: boolean; lastLoginAt: Date | null; emailVerified: boolean },
): Promise<boolean> {
  // A first login verifies the address before Better Auth's `session.create.after` hook sets
  // `last_login_at`: an account caught between the two counts as used, so it is never deleted
  // under someone who is logging in for the first time.
  if (user.lastLoginAt !== null || user.emailVerified || user.isPlatformAdmin) return true;
  const [membership] = await tx
    .select({ id: workingGroupMemberships.id })
    .from(workingGroupMemberships)
    .where(eq(workingGroupMemberships.userId, userId))
    .limit(1);
  const [admin] = await tx
    .select({ organizationId: organizationAdmins.organizationId })
    .from(organizationAdmins)
    .where(eq(organizationAdmins.userId, userId))
    .limit(1);
  const [request] = await tx
    .select({ id: membershipRequests.id })
    .from(membershipRequests)
    .where(and(eq(membershipRequests.userId, userId), eq(membershipRequests.status, "pending")))
    .limit(1);
  return membership !== undefined || admin !== undefined || request !== undefined;
}

/**
 * The user deletes their own account (the design, "Deleting an account"). A soft delete, in one
 * transaction:
 *
 * 1. No such user, or already deleted: `not_found`. The user is a platform admin and no other
 *    platform admin who has logged in remains (`hasOtherPlatformAdmin`, the rule of
 *    `revokePlatformAdmin`): `last_platform_admin`, and nothing changes. The user is the only
 *    coordinator of an active working group, or the only admin of an organization: `blocked`,
 *    with every such group and organization (`findBlockers`), and nothing changes.
 * 2. The personal fields are wiped: the name becomes `DELETED_ACCOUNT_NAME`, the address
 *    `deletedAccountEmail(id)`; phone and image are emptied; the platform admin flag is removed;
 *    `deleted_at` is set.
 * 3. Better Auth's rows for the user go: sessions, account rows, and the login codes and code
 *    requests of the old address.
 * 4. Their pending membership requests are withdrawn (with `membership-requests-changed` for each
 *    group), and their memberships and organization admin rows are deleted.
 * 5. One audit entry (actor `deletedBy`, by default the user; subject the user; no details) and
 *    `access-changed` for the user, which ends their open event streams.
 *
 * The `users` row stays, and so does everything that points at it: decided requests now, rounds
 * and drain checks later. It cannot be undone; the same address logs in later as a new account.
 *
 * `deletedBy` is the actor of the audit entry when someone else deletes the account (by default
 * the user). With `onlyIfUnused` (after a removal, `removeMembership`) the account is deleted only
 * when, read again under all the locks, it never logged in and has no membership, no admin row,
 * no pending request and no platform admin flag; otherwise nothing changes: `kept`.
 */
export async function deleteAccount(
  db: Db,
  input: { userId: string; now: Date; deletedBy?: AuditActor; onlyIfUnused?: boolean },
): Promise<DeleteAccountResult> {
  return db.transaction(async (tx): Promise<DeleteAccountResult> => {
    // Lock order: the platform admin lock, the user's request lock, the user's pending request
    // rows, the organizations the user administers and the working groups the user is a member
    // of (each in the order of their IDs, as every other taker of these locks), then the user
    // row. Every writer of the admin flag takes the first;
    // `createMembershipRequest` takes the second, so no request of this user can slip in after the
    // withdrawal below. The request rows come before the user row because a decision locks its
    // request row first and then, inserting the membership, takes a share lock on the user row
    // (the foreign key): the other order deadlocks. Here a decision that holds a request row
    // finishes first (the row then no longer matches `pending`); a decision that comes later waits
    // for this transaction and then finds the request withdrawn.
    await lockPlatformAdmins(tx);
    await lockMembershipRequestsOfUser(tx, input.userId);
    await tx
      .select({ id: membershipRequests.id })
      .from(membershipRequests)
      .where(
        and(eq(membershipRequests.userId, input.userId), eq(membershipRequests.status, "pending")),
      )
      .for("update");
    const held: HeldLocks = { organizationIds: new Set(), workingGroupIds: new Set() };
    await lockRolesOfUser(tx, input.userId, held);
    const [user] = await tx
      .select({
        email: users.email,
        isPlatformAdmin: users.isPlatformAdmin,
        lastLoginAt: users.lastLoginAt,
        emailVerified: users.emailVerified,
      })
      .from(users)
      .where(and(eq(users.id, input.userId), isNull(users.deletedAt)))
      .for("update");
    if (!user) return { outcome: "not_found" };
    // Read the memberships and admin rows again. A role given between the first read and the
    // user row lock is locked now, after the user row: out of the usual order (group and
    // organization locks before user rows). The role's writer has committed, but another
    // transaction can hold that group's or organization's lock and wait for this user row:
    // `setCoordinator`, `updateWorkingGroup` and `removeAdminRow` take the lock first and then
    // write an audit entry, whose `actor_user_id` (a foreign key) takes a key share lock on the
    // actor's user row. If this user is that actor at that moment, in a group or organization that
    // became theirs between the two reads, the two transactions deadlock. PostgreSQL detects it
    // and aborts one of them (that request answers 500); nothing is half written. Narrow enough to
    // accept.
    //
    // After the user row lock no role can be added for this account. Every function that gives a
    // role by address finds the account with `findOrCreateUser`. One that reached the row before
    // the update below holds it `for key share`, so it either committed before this lock or waits
    // for this transaction and then no longer finds the address (`user_not_found`). One whose
    // insert comes after the update below waits for this transaction too, and then makes a new
    // account at the freed address: correct, because the same address later is a new account and
    // the deleted one gets no role. A foreign key check alone would not stop the first case: it
    // waits for this transaction, then accepts the row, whose id has not changed. A membership
    // from an approved request is covered by the request row locks above.
    await lockRolesOfUser(tx, input.userId, held);

    if (input.onlyIfUnused && (await isInUse(tx, input.userId, user))) return { outcome: "kept" };
    if (user.isPlatformAdmin && !(await hasOtherPlatformAdmin(tx, input.userId)))
      return { outcome: "last_platform_admin" };
    const blockers = await findBlockers(tx, input.userId);
    if (blockers.length > 0) return { outcome: "blocked", blockers };

    await tx
      .update(users)
      .set({
        name: DELETED_ACCOUNT_NAME,
        email: deletedAccountEmail(input.userId),
        phone: null,
        image: null,
        emailVerified: false,
        isPlatformAdmin: false,
        deletedAt: input.now,
        updatedAt: input.now,
      })
      .where(eq(users.id, input.userId));

    await tx.delete(sessions).where(eq(sessions.userId, input.userId));
    await tx.delete(passkeys).where(eq(passkeys.userId, input.userId));
    await tx.delete(accounts).where(eq(accounts.userId, input.userId));
    await tx.delete(verifications).where(
      inArray(
        verifications.identifier,
        OTP_TYPES.map((type) => `${type}-otp-${user.email}`),
      ),
    );
    await tx.delete(loginCodeRequests).where(eq(loginCodeRequests.email, user.email));

    // The pending rows are locked since the start; a decision that approved one of them before
    // that has committed its membership, so the delete below removes it.
    const withdrawn = await tx
      .update(membershipRequests)
      .set({ status: "withdrawn", decidedAt: input.now })
      .where(
        and(eq(membershipRequests.userId, input.userId), eq(membershipRequests.status, "pending")),
      )
      .returning({ workingGroupId: membershipRequests.workingGroupId });
    const groupIds = [...new Set(withdrawn.map((row) => row.workingGroupId))];
    if (groupIds.length > 0) {
      const groups = await tx
        .select({ id: workingGroups.id, organizationId: workingGroups.organizationId })
        .from(workingGroups)
        .where(inArray(workingGroups.id, groupIds))
        .orderBy(workingGroups.id);
      for (const group of groups) {
        await notifyMembershipRequestsChanged(tx, {
          workingGroupId: group.id,
          organizationId: group.organizationId,
        });
      }
    }
    await tx
      .delete(workingGroupMemberships)
      .where(eq(workingGroupMemberships.userId, input.userId));
    await tx.delete(organizationAdmins).where(eq(organizationAdmins.userId, input.userId));

    await recordAudit(tx, {
      actor: input.deletedBy ?? { kind: "user", userId: input.userId },
      organizationId: null,
      action: "account.deleted",
      subject: { type: "user", id: input.userId },
    });
    await notifyAccessChanged(tx, input.userId);
    return { outcome: "deleted" };
  });
}

/**
 * The account whose address equals `email`, trimmed and in lower case: the whole address, never a
 * part of one (no `like`, so `%` and `_` are plain characters). `null` when there is none or it
 * was deleted; a deleted account's old address is free, and its replaced address never matches
 * (`isNull(deletedAt)`). The working groups are all the person's memberships, also of groups that
 * are switched off (a deletion removes those too), sorted by organization and then name in Dutch
 * order; the organizations they administer likewise. No phone number.
 */
export async function findAccountByEmail(db: Db, email: string): Promise<AccountSummary | null> {
  const [user] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      hasLoggedIn: userHasLoggedIn,
      isPlatformAdmin: users.isPlatformAdmin,
    })
    .from(users)
    .where(and(eq(users.email, email.trim().toLowerCase()), isNull(users.deletedAt)));
  if (!user) return null;
  const [memberships, administered] = await Promise.all([
    db
      .select({
        id: workingGroups.id,
        name: workingGroups.name,
        organizationId: organizations.id,
        organizationName: organizations.name,
        isCoordinator: workingGroupMemberships.isCoordinator,
      })
      .from(workingGroupMemberships)
      .innerJoin(workingGroups, eq(workingGroups.id, workingGroupMemberships.workingGroupId))
      .innerJoin(organizations, eq(organizations.id, workingGroups.organizationId))
      .where(eq(workingGroupMemberships.userId, user.id))
      .orderBy(
        dutchOrder(organizations.name),
        asc(organizations.id),
        dutchOrder(workingGroups.name),
        asc(workingGroups.id),
      ),
    db
      .select({ id: organizations.id, name: organizations.name })
      .from(organizationAdmins)
      .innerJoin(organizations, eq(organizations.id, organizationAdmins.organizationId))
      .where(eq(organizationAdmins.userId, user.id))
      .orderBy(dutchOrder(organizations.name), asc(organizations.id)),
  ]);
  return {
    ...user,
    organizationAdminOf: administered,
    workingGroups: memberships.map((row) => ({
      id: row.id,
      name: row.name,
      organization: { id: row.organizationId, name: row.organizationName },
      isCoordinator: row.isCoordinator,
    })),
  };
}

/**
 * The IDs of the accounts deleted after `since`, the one who was deleted first first, each once.
 * After a restore the list says which deletions to redo (`pnpm admin deleted-accounts-since`).
 */
export async function listAccountDeletionsSince(db: Db, since: Date): Promise<string[]> {
  const firstDeletion = min(auditLogEntries.occurredAt);
  const rows = await db
    .select({ userId: auditLogEntries.subjectId })
    .from(auditLogEntries)
    .where(
      and(eq(auditLogEntries.action, "account.deleted"), gt(auditLogEntries.occurredAt, since)),
    )
    .groupBy(auditLogEntries.subjectId)
    .orderBy(firstDeletion, auditLogEntries.subjectId);
  return rows.map((row) => row.userId);
}
