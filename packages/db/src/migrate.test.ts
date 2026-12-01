import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { sql } from "drizzle-orm";
import { runMigrations } from "./migrate";
import { createTestDatabase, newTestDatabaseName, type TestDatabase } from "./testing";

let t: TestDatabase | undefined;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.drop();
});

test("runs twice without error", async () => {
  await runMigrations(t!.url);
  await expect(runMigrations(t!.url)).resolves.toBeUndefined();
});

test("runs migrations without a statement timeout", async () => {
  const folder = await mkdtemp(join(tmpdir(), "padvinder-migrations-"));
  try {
    await mkdir(join(folder, "20990101000000_probe"));
    // Fails on purpose, so the probe leaves no row in the migrations table.
    await writeFile(
      join(folder, "20990101000000_probe", "migration.sql"),
      `DO $$ BEGIN
  IF current_setting('statement_timeout') <> '0' THEN
    RAISE EXCEPTION 'statement_timeout is set';
  END IF;
  RAISE EXCEPTION 'probe finished';
END $$;`,
    );
    await expect(runMigrations(t!.url, folder)).rejects.toThrow(/probe finished/);
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("rejects a folder without migrations", async () => {
  const empty = await mkdtemp(join(tmpdir(), "no-migrations-"));
  try {
    await expect(runMigrations(t!.url, empty)).rejects.toThrow(`No migrations found in ${empty}`);
  } finally {
    await rm(empty, { recursive: true });
  }
});

test("rejects a folder that does not exist", async () => {
  const missing = join(tmpdir(), "padvinder-missing-migrations");
  await expect(runMigrations(t!.url, missing)).rejects.toThrow(`No migrations found in ${missing}`);
});

test("rejects a folder without migrations before connecting", async () => {
  const missing = join(tmpdir(), "padvinder-missing-migrations");
  // Port 1 refuses connections, so a connection attempt would fail with another error.
  await expect(runMigrations("postgres://x:y@127.0.0.1:1/none", missing)).rejects.toThrow(
    /No migrations found/,
  );
});

test("migrates a database that already holds data in the old shape", async () => {
  // Start from an empty database with only the first two migrations, add a row, then migrate on.
  const old = await createTestDatabase();
  const firstTwo = await mkdtemp(join(tmpdir(), "padvinder-old-migrations-"));
  try {
    const all = join(import.meta.dirname, "..", "drizzle");
    const names = (await readdir(all, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const name of names.slice(0, 2))
      await cp(join(all, name), join(firstTwo, name), { recursive: true });
    await old.db.execute(sql`drop schema if exists drizzle cascade`);
    await old.db.execute(sql`drop schema public cascade`);
    await old.db.execute(sql`create schema public`);
    await runMigrations(old.url, firstTwo);
    await old.db.execute(
      sql`insert into worker_heartbeats (beat_at) values ('2027-01-10T19:00:00Z')`,
    );

    await runMigrations(old.url);

    const heartbeats = await old.pool.query("select count(*)::int as n from worker_heartbeats");
    expect(heartbeats.rows[0]).toEqual({ n: 1 });
    const tables = await old.pool.query(
      "select table_name from information_schema.tables where table_schema = 'public' and table_name in ('users', 'login_code_requests')",
    );
    expect(tables.rows).toHaveLength(2);
  } finally {
    await rm(firstTwo, { recursive: true });
    await old.drop();
  }
});

test("the migration applies to a database that already holds users and sessions", async () => {
  const old = await createTestDatabase();
  const folder = await mkdtemp(join(tmpdir(), "padvinder-old-migrations-"));
  try {
    const all = join(import.meta.dirname, "..", "drizzle");
    const names = (await readdir(all, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    // Everything before the migration that adds the access tables (later ones depend on it).
    for (const name of names.slice(
      0,
      names.findIndex((n) => n.endsWith("_access_tables_and_audit_log")),
    ))
      await cp(join(all, name), join(folder, name), { recursive: true });
    await old.db.execute(sql`drop schema if exists drizzle cascade`);
    await old.db.execute(sql`drop schema public cascade`);
    await old.db.execute(sql`create schema public`);
    await runMigrations(old.url, folder);
    const user = await old.pool.query(
      "insert into users (name, email, email_verified) values ('', 'old@example.test', true) returning id",
    );
    await old.pool.query(
      "insert into sessions (expires_at, token, user_id) values ('2027-06-01T00:00:00Z', 'tok', $1)",
      [user.rows[0].id],
    );

    await runMigrations(old.url);

    const rows = await old.pool.query(
      "select u.is_platform_admin, (select count(*)::int from sessions) as sessions from users u",
    );
    expect(rows.rows).toEqual([{ is_platform_admin: false, sessions: 1 }]);
    const tables = await old.pool.query(
      "select table_name from information_schema.tables where table_schema = 'public' and table_name in ('organizations', 'working_groups', 'working_group_memberships', 'organization_admins')",
    );
    expect(tables.rows).toHaveLength(4);
  } finally {
    await rm(folder, { recursive: true });
    await old.drop();
  }
});

test("the membership request migration applies to a database that already holds users and memberships", async () => {
  const old = await createTestDatabase();
  const folder = await mkdtemp(join(tmpdir(), "padvinder-old-migrations-"));
  try {
    const all = join(import.meta.dirname, "..", "drizzle");
    const names = (await readdir(all, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    const first = names.findIndex((n) => n.endsWith("_membership_requests"));
    expect(first).toBeGreaterThan(0);
    for (const name of names.slice(0, first))
      await cp(join(all, name), join(folder, name), { recursive: true });
    await old.db.execute(sql`drop schema if exists drizzle cascade`);
    await old.db.execute(sql`drop schema public cascade`);
    await old.db.execute(sql`create schema public`);
    await runMigrations(old.url, folder);
    const user = await old.pool.query(
      "insert into users (name, email, email_verified) values ('Oud', 'member@example.test', true) returning id",
    );
    const org = await old.pool.query(
      "insert into organizations (name) values ('Oude organisatie') returning id",
    );
    const group = await old.pool.query(
      "insert into working_groups (organization_id, name, city) values ($1, 'Oud', 'Voorbeeldstad') returning id",
      [org.rows[0].id],
    );
    await old.pool.query(
      "insert into working_group_memberships (user_id, working_group_id) values ($1, $2)",
      [user.rows[0].id, group.rows[0].id],
    );

    await runMigrations(old.url);

    const rows = await old.pool.query(
      "select u.deleted_at, (select count(*)::int from working_group_memberships) as memberships, (select count(*)::int from membership_requests) as requests from users u",
    );
    expect(rows.rows).toEqual([{ deleted_at: null, memberships: 1, requests: 0 }]);
  } finally {
    await rm(folder, { recursive: true });
    await old.drop();
  }
});

test("the species migrations apply to a database that already holds users, organizations and audit entries", async () => {
  const old = await createTestDatabase();
  const folder = await mkdtemp(join(tmpdir(), "padvinder-old-migrations-"));
  try {
    const all = join(import.meta.dirname, "..", "drizzle");
    const names = (await readdir(all, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    // The table migration (`_species`) comes before the one with the rows (`_official_species`).
    const first = names.findIndex((n) => n.endsWith("_species"));
    expect(first).toBeGreaterThan(0);
    expect(names[first + 1]).toMatch(/_official_species$/);
    for (const name of names.slice(0, first))
      await cp(join(all, name), join(folder, name), { recursive: true });
    await old.db.execute(sql`drop schema if exists drizzle cascade`);
    await old.db.execute(sql`drop schema public cascade`);
    await old.db.execute(sql`create schema public`);
    await runMigrations(old.url, folder);
    const user = await old.pool.query(
      "insert into users (name, email, email_verified) values ('Oud', 'species@example.test', true) returning id",
    );
    const org = await old.pool.query(
      "insert into organizations (name) values ('Oude organisatie') returning id",
    );
    await old.pool.query(
      "insert into audit_log_entries (actor_kind, actor_user_id, organization_id, action, subject_type, subject_id) values ('user', $1, $2, 'organization.created', 'organization', $2)",
      [user.rows[0].id, org.rows[0].id],
    );

    await runMigrations(old.url);

    const rows = await old.pool.query(
      "select (select count(*)::int from users) as users, (select count(*)::int from organizations) as organizations, (select count(*)::int from audit_log_entries) as entries, (select count(*)::int from species) as species",
    );
    expect(rows.rows).toEqual([{ users: 1, organizations: 1, entries: 1, species: 5 }]);
  } finally {
    await rm(folder, { recursive: true });
    await old.drop();
  }
});

test("the last_login_at migration gives each user who logged in the newest session's start, or else updated_at", async () => {
  const old = await createTestDatabase();
  const folder = await mkdtemp(join(tmpdir(), "padvinder-old-migrations-"));
  try {
    const all = join(import.meta.dirname, "..", "drizzle");
    const names = (await readdir(all, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    const column = names.findIndex((n) => n.endsWith("_last_login_at"));
    expect(column).toBeGreaterThan(0);
    expect(names[column + 1]).toMatch(/_backfill_last_login_at$/);
    for (const name of names.slice(0, column))
      await cp(join(all, name), join(folder, name), { recursive: true });
    await old.db.execute(sql`drop schema if exists drizzle cascade`);
    await old.db.execute(sql`drop schema public cascade`);
    await old.db.execute(sql`create schema public`);
    await runMigrations(old.url, folder);
    const user = async (
      email: string,
      { verified = true, deleted = false }: { verified?: boolean; deleted?: boolean } = {},
    ) =>
      (
        await old.pool.query(
          `insert into users (name, email, email_verified, updated_at, deleted_at)
           values ('Oud', $1, $2, '2026-09-15T08:00:00Z', $3) returning id`,
          [email, verified, deleted ? "2026-09-15T08:00:00Z" : null],
        )
      ).rows[0].id as string;
    const withSessions = await user("sessies@example.test");
    // Logged in once and logged out again: Better Auth deleted the session, but a code login
    // set email_verified.
    const loggedOut = await user("uitgelogd@example.test");
    // Made by the admin tool and never used.
    const neverUsed = await user("nooit@example.test", { verified: false });
    // deleteAccount clears email_verified; the migration skips a deleted account even without that.
    const deleted = await user("verwijderd@example.test", { deleted: true });
    for (const [token, createdAt] of [
      ["oud", "2026-10-01T10:00:00Z"],
      ["nieuw", "2026-11-01T10:00:00Z"],
    ] as const) {
      await old.pool.query(
        "insert into sessions (token, expires_at, created_at, user_id) values ($1, '2027-06-01T00:00:00Z', $2, $3)",
        [token, createdAt, withSessions],
      );
    }

    await runMigrations(old.url);

    const rows = await old.pool.query("select id, last_login_at from users where id = any($1)", [
      [withSessions, loggedOut, neverUsed, deleted],
    ]);
    const byId = new Map(rows.rows.map((r) => [r.id, r.last_login_at as Date | null]));
    expect(byId.get(withSessions)?.toISOString()).toBe("2026-11-01T10:00:00.000Z");
    expect(byId.get(loggedOut)?.toISOString()).toBe("2026-09-15T08:00:00.000Z");
    expect(byId.get(neverUsed)).toBeNull();
    expect(byId.get(deleted)).toBeNull();
  } finally {
    await rm(folder, { recursive: true });
    await old.drop();
  }
});

/**
 * A fresh database migrated up to, not including, the migration whose folder ends in `suffix`,
 * and the folder of the migrations it got. The caller drops the database and removes the folder.
 */
async function migratedBefore(suffix: string) {
  const old = await createTestDatabase();
  const folder = await mkdtemp(join(tmpdir(), "padvinder-old-migrations-"));
  const all = join(import.meta.dirname, "..", "drizzle");
  const names = (await readdir(all, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const index = names.findIndex((n) => n.endsWith(suffix));
  expect(index).toBeGreaterThan(0);
  for (const name of names.slice(0, index))
    await cp(join(all, name), join(folder, name), { recursive: true });
  await old.db.execute(sql`drop schema if exists drizzle cascade`);
  await old.db.execute(sql`drop schema public cascade`);
  await old.db.execute(sql`create schema public`);
  await runMigrations(old.url, folder);
  return {
    old,
    async cleanUp() {
      await rm(folder, { recursive: true });
      await old.drop();
    },
  };
}

test("the organization contact migration applies to a database that holds organizations", async () => {
  const { old, cleanUp } = await migratedBefore("_organization_contact_and_unique_name");
  try {
    await old.pool.query(
      "insert into organizations (name) values ('Paddentrek Voorbeeldstad'), ('Paddenwerkgroep Fictiefdorp')",
    );

    await runMigrations(old.url);

    const rows = await old.pool.query(
      "select name, contact_email from organizations order by name",
    );
    expect(rows.rows).toEqual([
      { name: "Paddentrek Voorbeeldstad", contact_email: null },
      { name: "Paddenwerkgroep Fictiefdorp", contact_email: null },
    ]);
    await expect(
      old.pool.query("insert into organizations (name) values ('PADDENTREK voorbeeldstad')"),
    ).rejects.toMatchObject({ code: "23505", constraint: "organizations_name_key" });
  } finally {
    await cleanUp();
  }
});

test("the organization contact migration fails when two names differ only in capitals", async () => {
  const { old, cleanUp } = await migratedBefore("_organization_contact_and_unique_name");
  try {
    await old.pool.query(
      "insert into organizations (name) values ('Paddentrek Voorbeeldstad'), ('paddentrek voorbeeldstad')",
    );
    await expect(runMigrations(old.url)).rejects.toThrow();
    const column = await old.pool.query(
      "select 1 from information_schema.columns where table_name = 'organizations' and column_name = 'contact_email'",
    );
    expect(column.rows).toEqual([]);
  } finally {
    await cleanUp();
  }
});

/** Inserts organizations and their working groups; returns the organization IDs by name. */
async function insertGroups(
  pool: { query: (text: string, values?: unknown[]) => Promise<{ rows: { id: string }[] }> },
  groups: Record<string, string[]>,
) {
  const ids: Record<string, string> = {};
  for (const [organization, names] of Object.entries(groups)) {
    const { rows } = await pool.query("insert into organizations (name) values ($1) returning id", [
      organization,
    ]);
    ids[organization] = rows[0]!.id;
    for (const name of names) {
      await pool.query(
        "insert into working_groups (organization_id, name, city) values ($1, $2, 'Voorbeeldstad')",
        [ids[organization], name],
      );
    }
  }
  return ids;
}

test("the working group name migration applies to a database that holds working groups", async () => {
  const { old, cleanUp } = await migratedBefore("_working_group_unique_name");
  try {
    // The same name in two organizations is fine, before and after.
    const ids = await insertGroups(old.pool, {
      "Paddentrek Voorbeeldstad": ["Noord", "Zuid"],
      "Paddenwerkgroep Fictiefdorp": ["Noord"],
    });

    await runMigrations(old.url);

    const rows = await old.pool.query("select name from working_groups order by name");
    expect(rows.rows).toEqual([{ name: "Noord" }, { name: "Noord" }, { name: "Zuid" }]);
    await expect(
      old.pool.query(
        "insert into working_groups (organization_id, name, city) values ($1, 'NOORD', 'X')",
        [ids["Paddentrek Voorbeeldstad"]],
      ),
    ).rejects.toMatchObject({ code: "23505", constraint: "working_groups_name_key" });
  } finally {
    await cleanUp();
  }
});

test("the working group name migration fails when two names in one organization differ only in capitals", async () => {
  const { old, cleanUp } = await migratedBefore("_working_group_unique_name");
  try {
    await insertGroups(old.pool, { "Paddentrek Voorbeeldstad": ["Noord", "noord"] });
    await expect(runMigrations(old.url)).rejects.toThrow();
    // One transaction: the old constraint is still there, the new index is not.
    const indexes = await old.pool.query(
      "select indexname from pg_indexes where tablename = 'working_groups' order by indexname",
    );
    expect(indexes.rows.map((row: { indexname: string }) => row.indexname)).toEqual([
      "working_groups_organization_id_name_key",
      "working_groups_pkey",
    ]);
  } finally {
    await cleanUp();
  }
});

test("the audit log index migration applies to a database that holds audit entries", async () => {
  const { old, cleanUp } = await migratedBefore("_audit_log_occurred_at_id_index");
  try {
    const { "Paddentrek Voorbeeldstad": organizationId } = await insertGroups(old.pool, {
      "Paddentrek Voorbeeldstad": ["Noord"],
    });
    for (const moment of ["2026-11-25T12:00:00.123456Z", "2026-11-25T12:00:00.123456Z"]) {
      await old.pool.query(
        "insert into audit_log_entries (occurred_at, actor_kind, organization_id, action, subject_type, subject_id) values ($1, 'system', $2, 'organization.created', 'organization', $2)",
        [moment, organizationId],
      );
    }

    await runMigrations(old.url);

    const entries = await old.pool.query("select count(*)::int as n from audit_log_entries");
    expect(entries.rows).toEqual([{ n: 2 }]);
    const index = await old.pool.query(
      "select indexdef from pg_indexes where indexname = 'audit_log_entries_occurred_at_id_idx'",
    );
    expect(index.rows).toEqual([
      {
        indexdef: expect.stringMatching(
          /ON public\.audit_log_entries USING btree \(occurred_at, id\)/,
        ),
      },
    ]);
  } finally {
    await cleanUp();
  }
});

test("refuses a database whose locale is not C.UTF-8, before migrating", async () => {
  const admin = new URL(t!.url);
  // A test database name, so the cleanup drops it if this run is interrupted.
  const name = newTestDatabaseName();
  admin.pathname = "/postgres";
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    await client.query(
      `create database "${name}" template template0 encoding 'UTF8' lc_collate 'C' lc_ctype 'C'`,
    );
    const url = new URL(t!.url);
    url.pathname = `/${name}`;
    const error = (await runMigrations(url.toString()).catch((e: unknown) => e)) as Error;
    expect(error.message).toBe(
      `Database ${name} has encoding/locale UTF8/C/C; PadVinder requires UTF8 with locale C.UTF-8. Recreate it with that locale before migrating.`,
    );
    // Nothing was migrated.
    const check = new pg.Client({ connectionString: url.toString() });
    await check.connect();
    try {
      const { rows } = await check.query("select to_regnamespace('drizzle') as schema");
      expect(rows[0].schema).toBeNull();
    } finally {
      await check.end();
    }
  } finally {
    await client.query(`drop database if exists "${name}" with (force)`);
    await client.end();
  }
});

test("accepts the test database, which has UTF8 and C.UTF-8", async () => {
  await expect(runMigrations(t!.url)).resolves.toBeUndefined();
});

test("the passkeys migration applies to a database that holds users and sessions; existing sessions are unconfirmed", async () => {
  const old = await createTestDatabase();
  const folder = await mkdtemp(join(tmpdir(), "padvinder-old-migrations-"));
  try {
    const all = join(import.meta.dirname, "..", "drizzle");
    const names = (await readdir(all, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    // Everything before the passkeys migration.
    for (const name of names.slice(
      0,
      names.findIndex((n) => n.endsWith("_passkeys")),
    ))
      await cp(join(all, name), join(folder, name), { recursive: true });
    await old.db.execute(sql`drop schema if exists drizzle cascade`);
    await old.db.execute(sql`drop schema public cascade`);
    await old.db.execute(sql`create schema public`);
    await runMigrations(old.url, folder);
    const user = await old.pool.query(
      "insert into users (name, email, email_verified) values ('', 'old-passkey@example.test', true) returning id",
    );
    await old.pool.query(
      "insert into sessions (expires_at, token, user_id) values ('2027-06-01T00:00:00Z', 'tok', $1)",
      [user.rows[0].id],
    );

    await runMigrations(old.url);

    const rows = await old.pool.query(
      "select passkey_verified_at, (select count(*)::int from passkeys) as passkeys from sessions",
    );
    expect(rows.rows).toEqual([{ passkey_verified_at: null, passkeys: 0 }]);
  } finally {
    await rm(folder, { recursive: true });
    await old.drop();
  }
});

test("a second passkey with the same credential_id is refused", async () => {
  const user = await t!.pool.query(
    "insert into users (name, email) values ('', 'passkey-unique@example.test') returning id",
  );
  const insert = () =>
    t!.pool.query(
      "insert into passkeys (public_key, user_id, credential_id, counter, device_type, backed_up) values ('pk', $1, 'cred-1', 4294967295, 'singleDevice', false)",
      [user.rows[0].id],
    );
  await insert();
  await expect(insert()).rejects.toMatchObject({ code: "23505" });
});

test("the drains migration applies to a database that holds organizations, users and audit entries", async () => {
  const { old, cleanUp } = await migratedBefore("_natural_order_collation");
  try {
    const org = await old.pool.query(
      "insert into organizations (name) values ('Paddentrek Voorbeeldstad') returning id",
    );
    const organizationId = org.rows[0].id;
    const user = await old.pool.query(
      "insert into users (name, email, email_verified) values ('Beheerder', 'beheerder@example.test', true) returning id",
    );
    const userId = user.rows[0].id;
    await old.pool.query(
      "insert into audit_log_entries (actor_kind, actor_user_id, action, subject_type, subject_id, organization_id) values ('user', $1, 'organization.created', 'organization', $2, $2)",
      [userId, organizationId],
    );

    await runMigrations(old.url);

    const orgs = await old.pool.query("select name from organizations");
    expect(orgs.rows).toEqual([{ name: "Paddentrek Voorbeeldstad" }]);
    const imp = await old.pool.query(
      "insert into drain_imports (organization_id, created_by, file_name, file_size_bytes, srid, srid_source, row_count) values ($1, $2, 'putten.geojson', 10, 4326, 'file', 3) returning id, status",
      [organizationId, userId],
    );
    expect(imp.rows[0].status).toBe("preparing");
    for (const [municipalId, distance] of [
      ["P-1", 10],
      ["P-2", 20],
      ["P-3", null],
    ] as const) {
      await old.pool.query(
        "insert into drains (organization_id, municipal_id, location, original_x, original_y, original_srid, distance_to_street_m, created_by_import_id) values ($1, $2, ST_SetSRID(ST_MakePoint(5.1, 52.0), 4326), 5.1, 52.0, 4326, $3, $4)",
        [organizationId, municipalId, distance, imp.rows[0].id],
      );
    }
    await old.pool.query("update drain_imports set status = 'expired' where id = $1", [
      imp.rows[0].id,
    ]);
    await expect(
      old.pool.query("update drain_imports set status = 'streets_ready' where id = $1", [
        imp.rows[0].id,
      ]),
    ).rejects.toMatchObject({ code: "23514", constraint: "drain_imports_status_check" });
    const far = await old.pool.query(
      "select municipal_id, far_from_street from drains order by municipal_id",
    );
    expect(far.rows).toEqual([
      { municipal_id: "P-1", far_from_street: false },
      { municipal_id: "P-2", far_from_street: true },
      { municipal_id: "P-3", far_from_street: true },
    ]);
  } finally {
    await cleanUp();
  }
});

test("natural_order sorts drain numbers as people read them", async () => {
  await runMigrations(t!.url);
  const { rows } = await t!.pool.query(
    "select v from unnest(array['P-10','P-2','p-3','100','20']) as v order by v collate natural_order",
  );
  expect(rows.map((r: { v: string }) => r.v)).toEqual(["20", "100", "P-2", "p-3", "P-10"]);
});

test("the transects migration applies to a database that holds drains and an applied import", async () => {
  const { old, cleanUp } = await migratedBefore("_transects");
  try {
    const { "Paddentrek Voorbeeldstad": organizationId } = await insertGroups(old.pool, {
      "Paddentrek Voorbeeldstad": ["Noord"],
    });
    const group = await old.pool.query("select id from working_groups");
    const user = await old.pool.query(
      "insert into users (name, email, email_verified) values ('Beheerder', 'beheerder@example.test', true) returning id",
    );
    const imp = await old.pool.query(
      "insert into drain_imports (organization_id, created_by, file_name, file_size_bytes, srid, srid_source, row_count, status) values ($1, $2, 'putten.geojson', 10, 4326, 'file', 1, 'applied') returning id",
      [organizationId, user.rows[0].id],
    );
    await old.pool.query(
      "insert into drains (organization_id, municipal_id, location, original_x, original_y, original_srid, distance_to_street_m, created_by_import_id) values ($1, 'P-1', ST_SetSRID(ST_MakePoint(5.1, 52.0), 4326), 5.1, 52.0, 4326, 5, $2)",
      [organizationId, imp.rows[0].id],
    );
    await old.pool.query(
      "insert into drain_import_rows (drain_import_id, municipal_id, location) values ($1, 'P-1', ST_SetSRID(ST_MakePoint(5.1, 52.0), 4326))",
      [imp.rows[0].id],
    );

    await runMigrations(old.url);

    const drains = await old.pool.query("select municipal_id from drains");
    expect(drains.rows).toEqual([{ municipal_id: "P-1" }]);
    const rows = await old.pool.query("select no_longer_along from drain_import_rows");
    expect(rows.rows).toEqual([{ no_longer_along: [] }]);
    const tables = await old.pool.query(
      "select tablename from pg_tables where tablename in ('transects', 'transect_drains') order by tablename",
    );
    expect(tables.rows).toEqual([{ tablename: "transect_drains" }, { tablename: "transects" }]);

    const insert = (name: string) =>
      old.pool.query(
        "insert into transects (organization_id, working_group_id, kind, name, line, waypoints, length_m, color) values ($1, $2, 'drain', $3, ST_SetSRID(ST_GeomFromText('LINESTRING(5.1 52.0, 5.2 52.1)'), 4326), ST_SetSRID(ST_GeomFromText('MULTIPOINT((5.1 52.0))'), 4326), 10, '#c8102e')",
        [organizationId, group.rows[0].id, name],
      );
    await insert("Rondje");
    await expect(insert("RONDJE")).rejects.toMatchObject({
      code: "23505",
      constraint: "transects_name_key",
    });
    await expect(old.pool.query("update transects set kind = 'other'")).rejects.toMatchObject({
      code: "23514",
      constraint: "transects_kind_check",
    });
  } finally {
    await cleanUp();
  }
});
