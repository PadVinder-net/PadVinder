import { parseArgs } from "node:util";
import { z } from "zod";
import { signSessionCookie } from "../auth/sign-session-cookie";
import {
  AdminError,
  type AdminErrorCode,
  createLoadTestData,
  createOrganization,
  createWorkingGroup,
  deleteAccount,
  listAccountDeletionsSince,
  listBlockerIds,
  grantCoordinator,
  grantOrganizationAdmin,
  getDrainImportErrorLog,
  grantPlatformAdmin,
  listOrganizations,
  markRestored,
  normalizeEmail,
  removeLoadTestData,
  revokeCoordinator,
  revokeOrganizationAdmin,
  revokePlatformAdmin,
  type AuditActor,
  type Db,
  type RoleChange,
} from "@padvinder/db";

export type AdminDeps = {
  db: Db;
  out(line: string): void;
  err(line: string): void;
  /** From `AUTH_SECRET`, `PADVINDER_ENVIRONMENT` and `PUBLIC_ORIGIN`; only the load test reads them. */
  env: { authSecret?: string; environment?: string; publicOrigin?: string };
};

const system: AuditActor = { kind: "system" };

const adminErrorText: Record<AdminErrorCode, string> = {
  organization_not_found: "There is no organization with that ID.",
  working_group_not_found: "There is no working group with that ID.",
  working_group_inactive: "That working group is inactive; a role there gives no rights.",
  user_not_found: "There is no user with that email address.",
  invalid_email: "That is not a valid email address.",
  invalid_name: "A name or a city cannot be empty.",
  name_taken: "That name is already taken.",
  last_platform_admin:
    "That is the last platform admin who has logged in. Make another one, and let them log in first.",
  last_organization_admin:
    "That is the last admin of the organization. Make someone else admin first.",
  membership_not_found: "There is no membership with that ID.",
  last_coordinator:
    "That is the last coordinator of the working group. Make someone else coordinator first.",
  no_coordinator: "That working group has no coordinator. Make someone coordinator first.",
  person_outside_organization:
    "That person has an account outside the organization. Choose someone else.",
  load_test_exists:
    "LoadTest data or loadtest-*@example.test accounts exist. Run load-test-teardown first; remove by hand an account that is a member elsewhere.",
};

/**
 * Never production (`docs/superpowers/specs/2026-12-11-load-test-design.md`, "2. Test data on
 * staging: setup and teardown").
 */
const LOAD_TEST_ENVIRONMENTS = new Set(["staging", "development"]);

/** False, with the refusal printed, outside staging and development. */
function loadTestAllowed(command: string, { env, err }: AdminDeps): boolean {
  if (env.environment && LOAD_TEST_ENVIRONMENTS.has(env.environment)) return true;
  err(`${command}: Runs only when PADVINDER_ENVIRONMENT is staging or development.`);
  return false;
}
const MAX_LOAD_TEST_USERS = 1000;

const helpLines = [
  "Usage: admin <command> [options]",
  "",
  "  list                                              Organizations with their working groups",
  "  create-organization --name <name> --admin-email <address> [--contact-email <address>]",
  "                                                    Prints the new ID",
  "  create-working-group --organization <id> --name <name> --city <city> --coordinator-email <address>",
  "                                                    Prints the new ID",
  "  grant-platform-admin --email <address>            Prints changed or unchanged",
  "  revoke-platform-admin --email <address>",
  "  grant-organization-admin --email <address> --organization <id>",
  "  revoke-organization-admin --email <address> --organization <id>",
  "  grant-coordinator --email <address> --working-group <id>",
  "  revoke-coordinator --email <address> --working-group <id>",
  "  drain-import-error-log --id <id>                  Prints the log of the run that failed a drain",
  "                                                    import, or 'no error log'; fails for an unknown ID",
  "  mark-restored --backup-taken-at <time>            Records that the database was restored from a backup taken at that time",
  "                                                    (ISO 8601 with an offset); phones then resend what they sent since. Prints the new ID",
  "  deleted-accounts-since --since <time>             Prints the IDs of accounts deleted after that time (ISO 8601 with an offset),",
  "                                                    oldest first, one per line, or 'none'",
  "  delete-account --user-id <id>                     Deletes that account as the system. Prints changed or unchanged;",
  "                                                    the last coordinator, organization admin or platform admin is refused",
  "  load-test-setup --users <n>                       Made-up data for the load test: the LoadTest organization, 10 drain",
  "                                                    routes and n volunteers. Prints JSON with a session cookie per user;",
  "                                                    only on staging or development",
  "  load-test-teardown                                Removes the LoadTest organization, everything under it and its",
  "                                                    users. Prints changed or unchanged; only on staging or development",
  "",
  "An organization always has an admin, and an active working group a coordinator: the last one",
  "cannot be revoked. list marks data from before that rule with [no admin] or [no coordinator].",
  "The grant commands create the account when the address is unknown: check the address carefully.",
  "Every change is written to the audit log as the system.",
];

type Handler = {
  options: readonly string[];
  /** Options that may be left out. */
  optional?: readonly string[];
  /** Resolves to an exit code when the command fails by itself; otherwise 0. */
  run(values: Record<string, string | undefined>, deps: AdminDeps): Promise<void | number>;
};

const printChange = (deps: AdminDeps, result: RoleChange, email: string) => {
  const word = result.changed ? "changed" : "unchanged";
  deps.out(result.created ? `${word} (new account for ${normalizeEmail(email)})` : word);
};

/** Options that hold an ID; a typo gets one clear line instead of a database error. */
const idOptions = new Set(["organization", "working-group", "id", "user-id"]);

const commands: Record<string, Handler> = {
  list: {
    options: [],
    async run(_values, { db, out }) {
      for (const organization of await listOrganizations(db)) {
        out(
          `organization ${organization.id} ${organization.name}${organization.hasAdmin ? "" : " [no admin]"}`,
        );
        for (const group of organization.workingGroups) {
          const mark = !group.active
            ? " [inactive]"
            : group.hasCoordinator
              ? ""
              : " [no coordinator]";
          out(`  working group ${group.id} ${group.name} (${group.city})${mark}`);
        }
      }
    },
  },
  "create-organization": {
    options: ["name", "admin-email"],
    optional: ["contact-email"],
    async run(v, { db, out }) {
      const input = {
        name: v.name!,
        adminEmail: v["admin-email"]!,
        contactEmail: v["contact-email"] ?? null,
      };
      const result = await createOrganization(db, input, system);
      out(result.id);
      if (result.adminCreated) out(`new account for ${normalizeEmail(input.adminEmail)}`);
    },
  },
  "create-working-group": {
    options: ["organization", "name", "city", "coordinator-email"],
    async run(v, { db, out }) {
      const input = {
        organizationId: v.organization!,
        name: v.name!,
        city: v.city!,
        coordinatorEmail: v["coordinator-email"]!,
      };
      const result = await createWorkingGroup(db, input, system);
      out(result.id);
      if (result.coordinatorCreated) {
        out(`new account for ${normalizeEmail(input.coordinatorEmail)}`);
      }
    },
  },
  "grant-platform-admin": {
    options: ["email"],
    async run(v, deps) {
      printChange(deps, await grantPlatformAdmin(deps.db, { email: v.email! }, system), v.email!);
    },
  },
  "revoke-platform-admin": {
    options: ["email"],
    async run(v, deps) {
      printChange(deps, await revokePlatformAdmin(deps.db, { email: v.email! }, system), v.email!);
    },
  },
  "grant-organization-admin": {
    options: ["email", "organization"],
    async run(v, deps) {
      const input = { email: v.email!, organizationId: v.organization! };
      printChange(deps, await grantOrganizationAdmin(deps.db, input, system), v.email!);
    },
  },
  "revoke-organization-admin": {
    options: ["email", "organization"],
    async run(v, deps) {
      const input = { email: v.email!, organizationId: v.organization! };
      printChange(deps, await revokeOrganizationAdmin(deps.db, input, system), v.email!);
    },
  },
  "grant-coordinator": {
    options: ["email", "working-group"],
    async run(v, deps) {
      const input = { email: v.email!, workingGroupId: v["working-group"]! };
      printChange(deps, await grantCoordinator(deps.db, input, system), v.email!);
    },
  },
  "drain-import-error-log": {
    options: ["id"],
    async run(v, { db, out, err }) {
      const log = await getDrainImportErrorLog(db, v.id!);
      if (log === undefined) {
        err("drain-import-error-log: There is no drain import with that ID.");
        return 1;
      }
      out(log === null ? "no error log" : log.trimEnd());
    },
  },
  "mark-restored": {
    options: ["backup-taken-at"],
    async run(v, { db, out, err }) {
      const text = v["backup-taken-at"]!;
      const parsed = z.iso.datetime({ offset: true }).safeParse(text);
      const backupTakenAt = parsed.success ? new Date(text) : null;
      if (backupTakenAt === null || Number.isNaN(backupTakenAt.getTime())) {
        err(
          "mark-restored: --backup-taken-at must be a time in ISO 8601 with an offset, such as 2027-03-12T02:00:00Z.",
        );
        return 1;
      }
      const now = new Date();
      if (backupTakenAt > now) {
        err("mark-restored: --backup-taken-at is in the future.");
        return 1;
      }
      out((await markRestored(db, { backupTakenAt, now })).id);
    },
  },
  "deleted-accounts-since": {
    options: ["since"],
    async run(v, { db, out, err }) {
      const text = v.since!;
      const since = z.iso.datetime({ offset: true }).safeParse(text).success
        ? new Date(text)
        : null;
      if (since === null || Number.isNaN(since.getTime())) {
        err(
          "deleted-accounts-since: --since must be a time in ISO 8601 with an offset, such as 2027-03-12T02:00:00Z.",
        );
        return 1;
      }
      const ids = await listAccountDeletionsSince(db, since);
      if (ids.length === 0) out("none");
      for (const id of ids) out(id);
    },
  },
  "delete-account": {
    options: ["user-id"],
    async run(v, { db, out, err }) {
      const userId = v["user-id"]!;
      const result = await deleteAccount(db, { userId, now: new Date(), deletedBy: system });
      switch (result.outcome) {
        case "deleted":
          out("changed");
          return;
        case "not_found":
          out("unchanged");
          return;
        case "last_platform_admin":
          err(
            "delete-account: That person is the last platform admin. Make someone else platform admin first, then run this again.",
          );
          return 1;
        case "blocked": {
          const ids = await listBlockerIds(db, userId);
          for (const id of ids.workingGroupIds) {
            err(
              `delete-account: That person is the last coordinator of working group ${id}. Make someone else coordinator first, then run this again.`,
            );
          }
          for (const id of ids.organizationIds) {
            err(
              `delete-account: That person is the last admin of organization ${id}. Make someone else admin first, then run this again.`,
            );
          }
          return 1;
        }
        case "kept":
          // Only with `onlyIfUnused`, which this command does not pass.
          throw new Error("A deletion by the administration tool was kept");
        default: {
          const unreachable: never = result;
          throw new Error(`Unknown outcome ${JSON.stringify(unreachable)}`);
        }
      }
    },
  },
  "load-test-setup": {
    options: ["users"],
    async run(v, deps) {
      const { db, out, err, env } = deps;
      if (!loadTestAllowed("load-test-setup", deps)) return 1;
      if (!env.authSecret || !env.publicOrigin) {
        err("load-test-setup: AUTH_SECRET and PUBLIC_ORIGIN must be set.");
        return 1;
      }
      const users = /^\d+$/.test(v.users!) ? Number(v.users) : NaN;
      if (!(users >= 1 && users <= MAX_LOAD_TEST_USERS)) {
        err(`load-test-setup: --users must be a whole number from 1 to ${MAX_LOAD_TEST_USERS}.`);
        return 1;
      }
      const data = await createLoadTestData(db, { users, now: new Date() });
      const secure = env.publicOrigin.startsWith("https://");
      const { authSecret } = env;
      out(
        JSON.stringify({
          organizationId: data.organizationId,
          transects: data.transects,
          users: data.users.map(({ userId, sessionToken }) => {
            const cookie = signSessionCookie({ token: sessionToken, secret: authSecret, secure });
            return { userId, cookie: `${cookie.name}=${cookie.value}` };
          }),
        }),
      );
    },
  },
  "load-test-teardown": {
    options: [],
    async run(_values, deps) {
      if (!loadTestAllowed("load-test-teardown", deps)) return 1;
      const result = await removeLoadTestData(deps.db);
      deps.out(result.changed ? "changed" : "unchanged");
    },
  },
  "revoke-coordinator": {
    options: ["email", "working-group"],
    async run(v, deps) {
      const input = { email: v.email!, workingGroupId: v["working-group"]! };
      printChange(deps, await revokeCoordinator(deps.db, input, system), v.email!);
    },
  },
};

/** Runs one admin command and returns the exit code. All output goes through `deps`. */
export async function runAdminCommand(argv: string[], deps: AdminDeps): Promise<number> {
  const [command, ...rest] = argv;
  if (command === undefined || command === "--help" || command === "help") {
    for (const line of helpLines) deps.out(line);
    return 0;
  }
  const handler = Object.hasOwn(commands, command) ? commands[command] : undefined;
  if (!handler) {
    deps.err(`Unknown command "${command}". Run with --help for the commands.`);
    return 1;
  }
  try {
    const { values } = parseArgs({
      args: rest,
      options: Object.fromEntries(
        [...handler.options, ...(handler.optional ?? [])].map((o) => [
          o,
          { type: "string" as const },
        ]),
      ),
      allowPositionals: false,
      strict: true,
    });
    const given = values as Record<string, string | undefined>;
    for (const option of handler.options) {
      if (!given[option]) {
        deps.err(`${command}: missing option --${option}`);
        return 1;
      }
    }
    for (const option of handler.options) {
      if (idOptions.has(option) && !z.uuid().safeParse(given[option]).success) {
        deps.err(`${command}: --${option} must be an ID (a UUID).`);
        return 1;
      }
    }
    return (await handler.run(given, deps)) ?? 0;
  } catch (error) {
    if (error instanceof AdminError) {
      deps.err(`${command}: ${adminErrorText[error.code]}`);
      return 1;
    }
    if (
      error instanceof TypeError &&
      (error as { code?: string }).code?.startsWith("ERR_PARSE_ARGS")
    ) {
      deps.err(`${command}: ${error.message}`);
      return 1;
    }
    throw error;
  }
}
