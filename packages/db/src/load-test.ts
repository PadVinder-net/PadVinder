import { randomBytes } from "node:crypto";
import { SAFETY_TEST, seasonOf, TRANSECT_COLORS, type LineString } from "@padvinder/contracts";
import { eq } from "drizzle-orm";
import { v7 } from "uuid";
import { AdminError } from "./admin";
import type { Db } from "./client";
import {
  drainImports,
  drains,
  organizations,
  safetyClearances,
  sessions,
  transectDrains,
  transects,
  users,
  workingGroupMemberships,
  workingGroups,
} from "./schema";
import { lower } from "./sql";
import { computeStreetRuns, lineCheck } from "./transect-route";
import { isUniqueViolation } from "./unique-violation";

/** The fixed name that marks the load test's organization; teardown removes only this one. */
export const LOAD_TEST_ORGANIZATION_NAME = "LoadTest";

export type LoadTestData = {
  organizationId: string;
  /** Drains in walking order. */
  transects: { transectId: string; drainIds: string[] }[];
  users: { userId: string; sessionToken: string }[];
};

const TRANSECT_COUNT = 10;
const DRAINS_PER_TRANSECT = 12;
const SESSION_DAYS = 30;

// A made-up area in the North Sea, so no position can be mistaken for a real drain. Each transect
// is a row from west to east, rows 200 m apart, drains 25 m apart.
const ORIGIN = { longitude: 3.8, latitude: 52.6 };
const METERS_PER_DEGREE_LATITUDE = 111_195;
const DRAIN_SPACING_M = 25;
const ROW_SPACING_M = 200;

function drainPosition(row: number, column: number): { longitude: number; latitude: number } {
  const metersPerDegreeLongitude =
    METERS_PER_DEGREE_LATITUDE * Math.cos((ORIGIN.latitude * Math.PI) / 180);
  return {
    longitude: ORIGIN.longitude + (column * DRAIN_SPACING_M) / metersPerDegreeLongitude,
    latitude: ORIGIN.latitude + (row * ROW_SPACING_M) / METERS_PER_DEGREE_LATITUDE,
  };
}

/**
 * Made-up data for the load test (issue #93), in one transaction: the `LoadTest` organization with
 * one working group, 10 drain routes of 12 drains, and `users` volunteers, each a member of the
 * group with a safety clearance for the season of `now` and one session of 30 days.
 *
 * Inserted directly, without audit entries, so teardown can remove every row again
 * (`docs/superpowers/specs/2026-12-11-load-test-design.md`, "No audit entries"). Throws
 * `AdminError("load_test_exists")` when the organization exists.
 */
export async function createLoadTestData(
  db: Db,
  input: { users: number; now: Date },
): Promise<LoadTestData> {
  if (!Number.isInteger(input.users) || input.users < 1) {
    throw new Error("The load test needs at least one user");
  }
  const { now } = input;
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(lower(organizations.name), LOAD_TEST_ORGANIZATION_NAME.toLowerCase()));
      if (existing) throw new AdminError("load_test_exists");

      const [organization] = await tx
        .insert(organizations)
        .values({ name: LOAD_TEST_ORGANIZATION_NAME })
        .returning({ id: organizations.id });
      const organizationId = organization!.id;
      const [group] = await tx
        .insert(workingGroups)
        .values({ organizationId, name: "LoadTest", city: "Testzee" })
        .returning({ id: workingGroups.id });
      const workingGroupId = group!.id;

      const people = Array.from({ length: input.users }, (_, i) => ({
        email: `loadtest-${i + 1}@example.test`,
        name: `LoadTest ${i + 1}`,
        emailVerified: true,
      }));
      const inserted = await tx
        .insert(users)
        .values(people)
        .returning({ id: users.id, email: users.email });
      const idByEmail = new Map(inserted.map((row) => [row.email, row.id]));
      const userIds = people.map((person) => idByEmail.get(person.email)!);

      await tx
        .insert(workingGroupMemberships)
        .values(userIds.map((userId) => ({ userId, workingGroupId })));
      await tx.insert(safetyClearances).values(
        userIds.map((userId) => ({
          id: v7(),
          userId,
          season: seasonOf(now),
          testVersion: SAFETY_TEST.version,
          passedAt: now,
          receivedAt: now,
        })),
      );
      const expiresAt = new Date(now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
      const sessionUsers = userIds.map((userId) => ({
        userId,
        sessionToken: randomBytes(24).toString("base64url"),
      }));
      await tx.insert(sessions).values(
        sessionUsers.map(({ userId, sessionToken }) => ({
          userId,
          token: sessionToken,
          expiresAt,
          createdAt: now,
          updatedAt: now,
        })),
      );

      const [drainImport] = await tx
        .insert(drainImports)
        .values({
          organizationId,
          createdBy: userIds[0]!,
          fileName: "loadtest.geojson",
          fileSizeBytes: 0,
          srid: 4326,
          sridSource: "form",
          status: "applied",
          rowCount: TRANSECT_COUNT * DRAINS_PER_TRANSECT,
          streetsReadyAt: now,
          readyAt: now,
          appliedAt: now,
        })
        .returning({ id: drainImports.id });

      const created: LoadTestData["transects"] = [];
      for (let row = 0; row < TRANSECT_COUNT; row++) {
        const positions = Array.from({ length: DRAINS_PER_TRANSECT }, (_, column) =>
          drainPosition(row, column),
        );
        const drainRows = await tx
          .insert(drains)
          .values(
            positions.map((p, column) => ({
              organizationId,
              municipalId: `LT-${row + 1}-${column + 1}`,
              location: { x: p.longitude, y: p.latitude },
              originalX: p.longitude,
              originalY: p.latitude,
              originalSrid: 4326,
              createdByImportId: drainImport!.id,
            })),
          )
          .returning({ id: drains.id, municipalId: drains.municipalId });
        const idByMunicipalId = new Map(drainRows.map((d) => [d.municipalId, d.id]));
        const drainIds = positions.map((_, column) =>
          idByMunicipalId.get(`LT-${row + 1}-${column + 1}`)!,
        );

        const line: LineString = {
          type: "LineString",
          coordinates: positions.map((p) => [p.longitude, p.latitude]),
        };
        const checked = await lineCheck(tx, line);
        if ("problem" in checked) throw new Error(`Load test line ${row + 1}: ${checked.problem}`);
        const [transect] = await tx
          .insert(transects)
          .values({
            organizationId,
            workingGroupId,
            kind: "drain",
            name: `LoadTest ${row + 1}`,
            line,
            waypoints: {
              type: "MultiPoint",
              coordinates: [line.coordinates[0]!, line.coordinates.at(-1)!],
            },
            lengthM: checked.lengthM,
            streetRuns: await computeStreetRuns(tx, line),
            color: TRANSECT_COLORS[row % TRANSECT_COLORS.length]!,
          })
          .returning({ id: transects.id });
        await tx
          .insert(transectDrains)
          .values(
            drainIds.map((drainId, i) => ({ transectId: transect!.id, drainId, position: i + 1 })),
          );
        created.push({ transectId: transect!.id, drainIds });
      }

      return { organizationId, transects: created, users: sessionUsers };
    });
  } catch (error) {
    if (isUniqueViolation(error, "organizations_name_key")) {
      throw new AdminError("load_test_exists");
    }
    throw error;
  }
}
