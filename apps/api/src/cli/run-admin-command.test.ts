import { gzipSync } from "node:zlib";
import { and, eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  auditLogEntries,
  createOrganization,
  createWorkingGroup,
  drainImports,
  latestDataRestore,
  organizationAdmins,
  organizations,
  users,
  workingGroupMemberships,
  workingGroups,
} from "@padvinder/db";
import { createTestDatabase, type TestDatabase } from "@padvinder/db/testing";
import { createTestApp } from "../testing/login";
import { testEnv } from "../test-env";
import { runAdminCommand, type AdminDeps } from "./run-admin-command";

let t: TestDatabase | undefined;
let out: string[];
let err: string[];
// A fresh database per test: the audit log cannot be emptied.
beforeEach(async () => {
  t = await createTestDatabase();
  out = [];
  err = [];
});
afterEach(async () => {
  vi.useRealTimers();
  await t?.drop();
});

const run = (...argv: string[]) => runWith({}, ...argv);

const runWith = (env: AdminDeps["env"], ...argv: string[]) =>
  runAdminCommand(argv, {
    db: t!.db,
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    env,
  });

async function addUser(email: string) {
  await t!.db.insert(users).values({ email, name: "", emailVerified: true });
}

test("create-organization needs --admin-email and prints the id first", async () => {
  expect(await run("create-organization", "--name", "Paddentrek Voorbeeldstad")).toBe(1);
  expect(err).toEqual([expect.stringContaining("--admin-email")]);
  expect(await t!.db.select().from(organizations)).toEqual([]);
  err.length = 0;
  await addUser("bram@example.test");
  expect(
    await run(
      "create-organization",
      "--name",
      "Paddentrek Voorbeeldstad",
      "--admin-email",
      "Bram@Example.test",
    ),
  ).toBe(0);
  expect(out).toEqual([expect.stringMatching(/^[0-9a-f-]{36}$/)]);
  expect(err).toEqual([]);
  const [admin] = await t!.db.select().from(organizationAdmins);
  expect(admin?.organizationId).toBe(out[0]);
});

test("create-organization says when it made an account", async () => {
  expect(
    await run(
      "create-organization",
      "--name",
      "Paddentrek Voorbeeldstad",
      "--admin-email",
      " Bram@Example.test ",
      "--contact-email",
      "Info@Example.test",
    ),
  ).toBe(0);
  expect(out).toEqual([
    expect.stringMatching(/^[0-9a-f-]{36}$/),
    "new account for bram@example.test",
  ]);
  const [organization] = await t!.db.select().from(organizations);
  expect(organization).toMatchObject({ id: out[0], contactEmail: "info@example.test" });
});

test("create-organization refuses a taken name with one line", async () => {
  await run("create-organization", "--name", "Org", "--admin-email", "a@example.test");
  expect(
    await run("create-organization", "--name", " org ", "--admin-email", "b@example.test"),
  ).toBe(1);
  expect(err).toEqual([expect.stringMatching(/name is already taken/)]);
});

test("revoke-organization-admin refuses the last admin", async () => {
  await run("create-organization", "--name", "Org", "--admin-email", "a@example.test");
  const orgId = out[0]!;
  out.length = 0;
  expect(
    await run("revoke-organization-admin", "--email", "a@example.test", "--organization", orgId),
  ).toBe(1);
  expect(err).toEqual([expect.stringMatching(/last admin/i)]);
  expect(out).toEqual([]);
  expect(await t!.db.select().from(organizationAdmins)).toHaveLength(1);
});

test("list marks an organization without an admin", async () => {
  await run("create-organization", "--name", "Met beheer", "--admin-email", "a@example.test");
  await run("create-organization", "--name", "Zonder beheer", "--admin-email", "b@example.test");
  const withoutId = out[2]!;
  await t!.db.delete(organizationAdmins).where(eq(organizationAdmins.organizationId, withoutId));
  out.length = 0;
  expect(await run("list")).toBe(0);
  expect(out).toContain(`organization ${withoutId} Zonder beheer [no admin]`);
  expect(out.find((line) => line.includes("Met beheer"))).not.toContain("[no admin]");
});

test("create-working-group, grant-coordinator and list work together", async () => {
  await run(
    "create-organization",
    "--name",
    "Paddentrek Voorbeeldstad",
    "--admin-email",
    "beheer@example.test",
  );
  const orgId = out[0]!;
  out.length = 0;
  expect(
    await run(
      "create-working-group",
      "--organization",
      orgId,
      "--name",
      "Noord",
      "--city",
      "Voorbeeldstad",
      "--coordinator-email",
      "beheer@example.test",
    ),
  ).toBe(0);
  const groupId = out[0]!;
  expect(out).toEqual([expect.stringMatching(/^[0-9a-f-]{36}$/)]);
  await addUser("co@example.test");
  out.length = 0;
  expect(
    await run("grant-coordinator", "--email", "Co@Example.test", "--working-group", groupId),
  ).toBe(0);
  expect(out).toEqual(["changed"]);
  out.length = 0;
  expect(await run("list")).toBe(0);
  const text = out.join("\n");
  expect(text).toContain("Paddentrek Voorbeeldstad");
  expect(text).toContain("Noord (Voorbeeldstad)");
  expect(text).toContain(orgId);
  expect(text).toContain(groupId);
  expect(text).not.toContain("example.test");
  expect(text).not.toContain("[no coordinator]");
});

async function newOrganizationId() {
  await run("create-organization", "--name", "Org", "--admin-email", "beheer@example.test");
  const id = out[0]!;
  out.length = 0;
  return id;
}

test("create-working-group needs --coordinator-email", async () => {
  const orgId = await newOrganizationId();
  expect(
    await run("create-working-group", "--organization", orgId, "--name", "Noord", "--city", "X"),
  ).toBe(1);
  expect(err).toEqual([expect.stringContaining("--coordinator-email")]);
  expect(await t!.db.select().from(workingGroups)).toEqual([]);
  err.length = 0;
  expect(
    await run(
      "create-working-group",
      "--organization",
      orgId,
      "--name",
      "Noord",
      "--city",
      "X",
      "--coordinator-email",
      " Carla@Example.test ",
    ),
  ).toBe(0);
  expect(out).toEqual([
    expect.stringMatching(/^[0-9a-f-]{36}$/),
    "new account for carla@example.test",
  ]);
  expect(err).toEqual([]);
  const [membership] = await t!.db.select().from(workingGroupMemberships);
  expect(membership).toMatchObject({ workingGroupId: out[0], isCoordinator: true });
});

test("revoke-coordinator refuses the last coordinator of an active group", async () => {
  const orgId = await newOrganizationId();
  await run(
    "create-working-group",
    "--organization",
    orgId,
    "--name",
    "Noord",
    "--city",
    "X",
    "--coordinator-email",
    "carla@example.test",
  );
  const groupId = out[0]!;
  out.length = 0;
  expect(
    await run("revoke-coordinator", "--email", "carla@example.test", "--working-group", groupId),
  ).toBe(1);
  expect(err).toEqual([expect.stringMatching(/last coordinator/i)]);
  expect(out).toEqual([]);
  expect(await t!.db.select().from(workingGroupMemberships)).toMatchObject([
    { isCoordinator: true },
  ]);
});

test("list marks an active working group without a coordinator", async () => {
  const orgId = await newOrganizationId();
  for (const name of ["Met", "Zonder", "Uit"]) {
    await run(
      "create-working-group",
      "--organization",
      orgId,
      "--name",
      name,
      "--city",
      "X",
      "--coordinator-email",
      `${name.toLowerCase()}@example.test`,
    );
  }
  const [, withoutId, offId] = out.filter((line) => /^[0-9a-f-]{36}$/.test(line));
  for (const id of [withoutId!, offId!]) {
    await t!.db
      .delete(workingGroupMemberships)
      .where(eq(workingGroupMemberships.workingGroupId, id));
  }
  await t!.db.update(workingGroups).set({ active: false }).where(eq(workingGroups.id, offId!));
  out.length = 0;
  expect(await run("list")).toBe(0);
  expect(out).toContain(`  working group ${withoutId} Zonder (X) [no coordinator]`);
  expect(out).toContain(`  working group ${offId} Uit (X) [inactive]`);
  expect(out.find((line) => line.includes(" Met "))).not.toContain("[no coordinator]");
});

test("grant twice prints changed, then unchanged", async () => {
  await addUser("a@example.test");
  await run("grant-platform-admin", "--email", "a@example.test");
  await run("grant-platform-admin", "--email", "a@example.test");
  expect(out).toEqual(["changed", "unchanged"]);
  const [row] = await t!.db.select().from(users).where(eq(users.email, "a@example.test"));
  expect(row?.isPlatformAdmin).toBe(true);
});

test("organization admin grant and revoke", async () => {
  await run("create-organization", "--name", "Org", "--admin-email", "beheer@example.test");
  const orgId = out[0]!;
  await addUser("a@example.test");
  out.length = 0;
  await run("grant-organization-admin", "--email", "a@example.test", "--organization", orgId);
  await run("revoke-organization-admin", "--email", "a@example.test", "--organization", orgId);
  await run("revoke-organization-admin", "--email", "a@example.test", "--organization", orgId);
  expect(out).toEqual(["changed", "changed", "unchanged"]);
});

test("revoking the last platform admin exits 1 with a clear line", async () => {
  await addUser("a@example.test");
  await run("grant-platform-admin", "--email", "a@example.test");
  out.length = 0;
  expect(await run("revoke-platform-admin", "--email", "a@example.test")).toBe(1);
  expect(err.join("\n")).toMatch(/last platform admin/i);
  expect(out).toEqual([]);
});

test("a name or city of only spaces exits 1 with one line", async () => {
  expect(await run("create-organization", "--name", "  ", "--admin-email", "a@example.test")).toBe(
    1,
  );
  expect(err).toEqual([expect.stringMatching(/cannot be empty/)]);
  err.length = 0;
  const orgId = await newOrganizationId();
  expect(
    await run(
      "create-working-group",
      "--organization",
      orgId,
      "--name",
      "Noord",
      "--city",
      " ",
      "--coordinator-email",
      "c@example.test",
    ),
  ).toBe(1);
  expect(err).toEqual([expect.stringMatching(/cannot be empty/)]);
  expect(await t!.db.select().from(workingGroups)).toEqual([]);
});

test("an unknown user exits 1 with one line", async () => {
  expect(await run("revoke-platform-admin", "--email", "nobody@example.test")).toBe(1);
  expect(err).toEqual([expect.stringMatching(/no user with that email/i)]);
});

test("a missing option exits 1 and names the option", async () => {
  expect(await run("create-working-group", "--organization", "x", "--name", "Noord")).toBe(1);
  expect(err.join("\n")).toContain("--city");
});

test("an unknown option exits 1", async () => {
  expect(await run("list", "--bogus")).toBe(1);
  expect(err).toHaveLength(1);
});

test("an unknown command exits 1", async () => {
  expect(await run("frobnicate")).toBe(1);
  expect(err.join("\n")).toContain("frobnicate");
});

test("no command and --help print the help and exit 0", async () => {
  expect(await run()).toBe(0);
  expect(out.join("\n")).toContain("create-working-group");
  out.length = 0;
  expect(await run("--help")).toBe(0);
  expect(out.join("\n")).toContain("grant-coordinator");
  expect(err).toEqual([]);
});

test("a grant for an unknown address says it made a new account", async () => {
  expect(await run("grant-platform-admin", "--email", " New@Example.test ")).toBe(0);
  expect(await run("grant-platform-admin", "--email", "new@example.test")).toBe(0);
  expect(out).toEqual(["changed (new account for new@example.test)", "unchanged"]);
});

test("an invalid address exits 1 and writes nothing", async () => {
  expect(await run("grant-platform-admin", "--email", "not-an-address")).toBe(1);
  expect(err).toEqual([expect.stringMatching(/not a valid email/i)]);
  expect(await t!.db.select().from(users)).toEqual([]);
});

test("an ID option that is not a UUID exits 1 with one line", async () => {
  expect(await run("grant-coordinator", "--email", "a@example.test", "--working-group", "x")).toBe(
    1,
  );
  expect(err).toEqual([expect.stringMatching(/--working-group must be an ID/)]);
});

test("--help warns that grants create accounts", async () => {
  await run("--help");
  expect(out.join("\n")).toMatch(/create the account/);
});

test("drain-import-error-log prints the log, says when there is none, and fails for an unknown ID", async () => {
  const org = await createOrganization(
    t!.db,
    { name: "Putten", adminEmail: "putten@example.test" },
    { kind: "system" },
  );
  const make = (errorLogGzip: Buffer | null) =>
    t!.db
      .insert(drainImports)
      .values({
        organizationId: org.id,
        createdBy: org.adminUserId,
        fileName: "p.geojson",
        fileSizeBytes: 1,
        srid: 4326,
        sridSource: "form",
        status: "failed",
        rowCount: 1,
        errorLogGzip,
      })
      .returning({ id: drainImports.id })
      .then(([row]) => row!.id);

  const withLog = await make(gzipSync('{"msg":"one"}\n{"msg":"two"}\n'));
  expect(await run("drain-import-error-log", "--id", withLog)).toBe(0);
  expect(out).toEqual(['{"msg":"one"}\n{"msg":"two"}']);

  out.length = 0;
  expect(await run("drain-import-error-log", "--id", await make(null))).toBe(0);
  expect(out).toEqual(["no error log"]);

  out.length = 0;
  expect(await run("drain-import-error-log", "--id", "01a23312-7cb2-7ba6-a777-65b1459a79a2")).toBe(
    1,
  );
  expect(err).toEqual([expect.stringContaining("no drain import")]);
  expect(out).toEqual([]);
  expect(await run("drain-import-error-log", "--id", "nope")).toBe(1);
  expect(await run("--help")).toBe(0);
  expect(out.join("\n")).toContain("drain-import-error-log --id <id>");
});

test("mark-restored records a restore and prints its ID", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-03-12T09:00:00Z") });
  expect(await run("mark-restored", "--backup-taken-at", "2027-03-12T02:00:00Z")).toBe(0);
  expect(out).toEqual([expect.stringMatching(/^[0-9a-f-]{36}$/)]);
  expect(await latestDataRestore(t!.db)).toEqual({
    id: out[0],
    backupTakenAt: new Date("2027-03-12T02:00:00Z"),
  });
});

test.each(["yesterday", "2027-03-12T02:00:00", "2027-03-12"])(
  "mark-restored refuses %s",
  async (time) => {
    expect(await run("mark-restored", "--backup-taken-at", time)).toBe(1);
    expect(err).toEqual([
      "mark-restored: --backup-taken-at must be a time in ISO 8601 with an offset, such as 2027-03-12T02:00:00Z.",
    ]);
    expect(await latestDataRestore(t!.db)).toBeNull();
  },
);

test("mark-restored refuses a time in the future", async () => {
  const future = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  expect(await run("mark-restored", "--backup-taken-at", future)).toBe(1);
  expect(err).toEqual(["mark-restored: --backup-taken-at is in the future."]);
  expect(await latestDataRestore(t!.db)).toBeNull();
});

async function plainUser(email: string) {
  const [row] = await t!.db
    .insert(users)
    .values({ email, name: "Jan Jansen", emailVerified: true })
    .returning({ id: users.id });
  return row!.id;
}

const deletionEntries = (userId: string) =>
  t!.db
    .select()
    .from(auditLogEntries)
    .where(
      and(eq(auditLogEntries.subjectId, userId), eq(auditLogEntries.action, "account.deleted")),
    );

test("delete-account deletes a volunteer as the system, and says unchanged the second time", async () => {
  const userId = await plainUser("jan@example.test");
  expect(await run("delete-account", "--user-id", userId)).toBe(0);
  expect(out).toEqual(["changed"]);
  const [row] = await t!.db.select().from(users).where(eq(users.id, userId));
  expect(row?.deletedAt).toBeInstanceOf(Date);
  expect(await deletionEntries(userId)).toEqual([
    expect.objectContaining({ actorKind: "system", actorUserId: null }),
  ]);
  out.length = 0;
  expect(await run("delete-account", "--user-id", userId)).toBe(0);
  expect(out).toEqual(["unchanged"]);
  expect(await deletionEntries(userId)).toHaveLength(1);
});

test("delete-account on an unknown ID says unchanged; a non-UUID is refused", async () => {
  expect(await run("delete-account", "--user-id", uuidv7())).toBe(0);
  expect(out).toEqual(["unchanged"]);
  expect(await run("delete-account", "--user-id", "not-a-uuid")).toBe(1);
  expect(err).toEqual(["delete-account: --user-id must be an ID (a UUID)."]);
});

test("delete-account names the working group of the last coordinator and the organization of the last admin, and deletes nothing", async () => {
  const org = await createOrganization(
    t!.db,
    { name: "Voorbeeld", adminEmail: "admin@example.test", contactEmail: null },
    { kind: "system" },
  );
  const group = await createWorkingGroup(
    t!.db,
    { organizationId: org.id, name: "Noord", city: "Stad", coordinatorEmail: "admin@example.test" },
    { kind: "system" },
  );
  const [admin] = await t!.db.select().from(users).where(eq(users.email, "admin@example.test"));
  expect(await run("delete-account", "--user-id", admin!.id)).toBe(1);
  expect(err).toEqual([
    `delete-account: That person is the last coordinator of working group ${group.id}. Make someone else coordinator first, then run this again.`,
    `delete-account: That person is the last admin of organization ${org.id}. Make someone else admin first, then run this again.`,
  ]);
  expect(out).toEqual([]);
  expect(await deletionEntries(admin!.id)).toEqual([]);
});

test("delete-account refuses the last platform admin", async () => {
  const userId = await plainUser("hoofd@example.test");
  await t!.db
    .update(users)
    .set({ isPlatformAdmin: true, lastLoginAt: new Date() })
    .where(eq(users.id, userId));
  expect(await run("delete-account", "--user-id", userId)).toBe(1);
  expect(err).toEqual([
    "delete-account: That person is the last platform admin. Make someone else platform admin first, then run this again.",
  ]);
  expect(await deletionEntries(userId)).toEqual([]);
});

test("deleted-accounts-since prints the IDs of later deletions, or none", async () => {
  const first = await plainUser("een@example.test");
  const second = await plainUser("twee@example.test");
  const before = new Date(Date.now() - 1000).toISOString();
  expect(await run("deleted-accounts-since", "--since", before)).toBe(0);
  expect(out).toEqual(["none"]);
  await run("delete-account", "--user-id", first);
  await run("delete-account", "--user-id", second);
  out.length = 0;
  expect(await run("deleted-accounts-since", "--since", before)).toBe(0);
  expect(out).toEqual([first, second]);
  out.length = 0;
  expect(
    await run("deleted-accounts-since", "--since", new Date(Date.now() + 1000).toISOString()),
  ).toBe(0);
  expect(out).toEqual(["none"]);
});

test("deleted-accounts-since refuses a time without an offset", async () => {
  expect(await run("deleted-accounts-since", "--since", "2027-03-12")).toBe(1);
  expect(err).toEqual([
    "deleted-accounts-since: --since must be a time in ISO 8601 with an offset, such as 2027-03-12T02:00:00Z.",
  ]);
});

test("the help lists the commands that redo deletions", async () => {
  await run("--help");
  expect(out.join("\n")).toContain("deleted-accounts-since --since <time>");
  expect(out.join("\n")).toContain("delete-account --user-id <id>");
});

const loadTestEnv = {
  authSecret: testEnv.AUTH_SECRET,
  environment: "development",
  publicOrigin: testEnv.PUBLIC_ORIGIN,
};

type LoadTestOutput = {
  organizationId: string;
  transects: { transectId: string; drainIds: string[] }[];
  users: { userId: string; cookie: string }[];
};

test.each([
  ["production", { ...loadTestEnv, environment: "production" }],
  ["an unset environment", { ...loadTestEnv, environment: undefined }],
])("load-test-setup refuses in %s and writes nothing", async (_name, env) => {
  expect(await runWith(env, "load-test-setup", "--users", "3")).toBe(1);
  expect(err).toEqual([
    "load-test-setup: Runs only when PADVINDER_ENVIRONMENT is staging or development.",
  ]);
  expect(out).toEqual([]);
  expect(
    await t!.db.select().from(organizations).where(eq(organizations.name, "LoadTest")),
  ).toEqual([]);
});

test("load-test-setup prints the data with a cookie per user", async () => {
  expect(await runWith(loadTestEnv, "load-test-setup", "--users", "3")).toBe(0);
  expect(err).toEqual([]);
  expect(out).toHaveLength(1);
  const printed = JSON.parse(out[0]!) as LoadTestOutput;
  expect(printed.users).toHaveLength(3);
  expect(printed.transects).toHaveLength(10);
  for (const user of printed.users) {
    expect(user.cookie.startsWith("padvinder.session_token=")).toBe(true);
  }
  expect(await runWith(loadTestEnv, "load-test-setup", "--users", "3")).toBe(1);
  expect(err).toEqual([
    "load-test-setup: LoadTest data or loadtest-*@example.test accounts exist. Run load-test-teardown first; remove by hand an account that is a member elsewhere.",
  ]);
});

test("a user from load-test-setup can start a round and record a check", async () => {
  const ctx = await createTestApp();
  try {
    const code = await runAdminCommand(["load-test-setup", "--users", "1"], {
      db: ctx.t.db,
      out: (line) => out.push(line),
      err: (line) => err.push(line),
      env: loadTestEnv,
    });
    expect(code).toBe(0);
    const printed = JSON.parse(out[0]!) as LoadTestOutput;
    const headers = { cookie: printed.users[0]!.cookie };
    const transect = printed.transects[0]!;
    const roundId = uuidv7();
    const round = await ctx.app.inject({
      method: "POST",
      url: "/api/rounds",
      headers,
      payload: {
        id: roundId,
        transectId: transect.transectId,
        startedAt: new Date().toISOString(),
      },
    });
    expect(round.statusCode).toBe(201);
    const check = await ctx.app.inject({
      method: "POST",
      url: "/api/drain-checks",
      headers,
      payload: {
        id: uuidv7(),
        drainId: transect.drainIds[0],
        roundId,
        observedAt: new Date().toISOString(),
        location: null,
        outcome: "empty",
        failureReason: null,
        failureText: null,
        note: null,
        animals: [],
      },
    });
    expect(check.statusCode).toBe(201);
  } finally {
    await ctx.close();
  }
});

test.each([
  ["production", { ...loadTestEnv, environment: "production" }],
  ["an unset environment", { ...loadTestEnv, environment: undefined }],
])("teardown refuses in %s", async (_name, env) => {
  expect(await runWith(loadTestEnv, "load-test-setup", "--users", "1")).toBe(0);
  out = [];
  expect(await runWith(env, "load-test-teardown")).toBe(1);
  expect(err).toEqual([
    "load-test-teardown: Runs only when PADVINDER_ENVIRONMENT is staging or development.",
  ]);
  expect(out).toEqual([]);
  expect(
    await t!.db.select().from(organizations).where(eq(organizations.name, "LoadTest")),
  ).toHaveLength(1);
});

test("teardown twice prints unchanged", async () => {
  expect(await runWith(loadTestEnv, "load-test-setup", "--users", "2")).toBe(0);
  out = [];
  expect(await runWith(loadTestEnv, "load-test-teardown")).toBe(0);
  expect(await runWith(loadTestEnv, "load-test-teardown")).toBe(0);
  expect(err).toEqual([]);
  expect(out).toEqual(["changed", "unchanged"]);
  expect(
    await t!.db.select().from(organizations).where(eq(organizations.name, "LoadTest")),
  ).toEqual([]);
  expect(await runWith(loadTestEnv, "load-test-setup", "--users", "2")).toBe(0);
});

test("the help lists load-test-teardown", async () => {
  await run("--help");
  expect(out.join("\n")).toContain("load-test-teardown");
});
