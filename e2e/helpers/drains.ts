import { readFileSync } from "node:fs";
import { basename } from "node:path";
import type { BrowserContext } from "@playwright/test";

function portalOrigin(): string {
  const port = process.env.PORTAL_PORT;
  if (!port) throw new Error("PORTAL_PORT is not set. Run scripts/setup-workspace.sh.");
  return `http://localhost:${port}`;
}

/**
 * Imports a GeoJSON file of drains in WGS84 through the API, as the admin whose session the
 * context holds (confirmed): upload, wait until the overview is ready (the worker builds it),
 * apply. `context.request` sends no Origin, so it is set to the portal's.
 */
export async function importDrains(
  context: BrowserContext,
  organizationId: string,
  file: string,
): Promise<void> {
  const origin = portalOrigin();
  const headers = { origin };
  const upload = await context.request.post(
    `${origin}/api/organizations/${organizationId}/drain-imports`,
    {
      headers,
      multipart: {
        srid: "4326",
        file: {
          name: basename(file),
          mimeType: "application/geo+json",
          buffer: readFileSync(file),
        },
      },
    },
  );
  if (!upload.ok())
    throw new Error(`Uploading drains failed: ${upload.status()} ${await upload.text()}`);
  const { id } = (await upload.json()) as { id: string };

  const deadline = Date.now() + 60_000;
  for (;;) {
    const response = await context.request.get(`${origin}/api/drain-imports/${id}`, { headers });
    if (!response.ok()) {
      throw new Error(
        `Reading the drain import failed: ${response.status()} ${await response.text()}`,
      );
    }
    const { status } = (await response.json()) as { status: string };
    if (status === "ready") break;
    if (status === "failed" || Date.now() > deadline) {
      throw new Error(`The drain import is ${status}, not ready.`);
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  const applied = await context.request.post(`${origin}/api/drain-imports/${id}/apply`, {
    headers,
  });
  if (!applied.ok())
    throw new Error(`Applying drains failed: ${applied.status()} ${await applied.text()}`);
}

/** The positions of the features of a drain file, in file order, by their `properties.id`. */
export function drainsOf(file: string): { id: string; longitude: number; latitude: number }[] {
  const collection = JSON.parse(readFileSync(file, "utf8")) as {
    features: {
      properties: { id: string };
      geometry: { coordinates: [number, number] };
    }[];
  };
  return collection.features.map((feature) => ({
    id: feature.properties.id,
    longitude: feature.geometry.coordinates[0],
    latitude: feature.geometry.coordinates[1],
  }));
}

/** The organization's drains as the map has them, through the API, as the context's person. */
export async function drainPoints(
  context: BrowserContext,
  organizationId: string,
): Promise<{ id: string; municipalId: string; longitude: number; latitude: number }[]> {
  const origin = portalOrigin();
  const response = await context.request.get(
    `${origin}/api/organizations/${organizationId}/drains/map`,
    { headers: { origin } },
  );
  if (!response.ok())
    throw new Error(`Reading the drains failed: ${response.status()} ${await response.text()}`);
  const { drains } = (await response.json()) as {
    drains: { id: string; municipalId: string; longitude: number; latitude: number }[];
  };
  return drains.map(({ id, municipalId, longitude, latitude }) => ({
    id,
    municipalId,
    longitude,
    latitude,
  }));
}

/**
 * Makes a drain route through the API, as the admin whose session the context holds (confirmed):
 * the line runs straight through the drains in the given order, its ends are the waypoints, and the
 * drains are on it. Returns the transect's ID.
 */
export async function createDrainRoute(
  context: BrowserContext,
  input: {
    organizationId: string;
    workingGroupId: string;
    name: string;
    drains: { id: string; longitude: number; latitude: number }[];
  },
): Promise<string> {
  const origin = portalOrigin();
  const coordinates = input.drains.map((drain) => [drain.longitude, drain.latitude]);
  const response = await context.request.post(
    `${origin}/api/organizations/${input.organizationId}/transects`,
    {
      headers: { origin },
      data: {
        workingGroupId: input.workingGroupId,
        name: input.name,
        kind: "drain",
        route: {
          line: { type: "LineString", coordinates },
          waypoints: { type: "MultiPoint", coordinates: [coordinates[0], coordinates.at(-1)] },
          drainIds: input.drains.map((drain) => drain.id),
        },
      },
    },
  );
  if (!response.ok())
    throw new Error(`Making the route failed: ${response.status()} ${await response.text()}`);
  const { id } = (await response.json()) as { id: string };
  return id;
}
