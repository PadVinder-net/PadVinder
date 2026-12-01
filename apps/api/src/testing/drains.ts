import { buildDrainImportOverview } from "@padvinder/db";
import { importTestDrains } from "@padvinder/db/testing";
import type { Cast } from "./cast";
import type { TestApp } from "./login";

/** Made-up drains: three in the cast's organization, one in the other. Returns one of each. */
export async function createCastDrains(
  ctx: TestApp,
  cast: Cast,
): Promise<{ drainId: string; foreignDrainId: string }> {
  const createdBy = cast.members.platformAdmin.userId;
  const own = await importTestDrains(ctx.t.db, {
    organizationId: cast.organization.id,
    createdBy,
    drains: [
      { municipalId: "T-1", longitude: 5.171, latitude: 52.031 },
      { municipalId: "T-2", longitude: 5.172, latitude: 52.032 },
      { municipalId: "T-10", longitude: 5.173, latitude: 52.033 },
    ],
  });
  const foreign = await importTestDrains(ctx.t.db, {
    organizationId: cast.otherOrganization.id,
    createdBy,
    drains: [{ municipalId: "F-1", longitude: 5.174, latitude: 52.034 }],
  });
  return { drainId: own.drainIds[0]!, foreignDrainId: foreign.drainIds[0]! };
}

/** Builds a multipart body the way a browser does, through `FormData`; `srid` goes before the file. */
export async function multipartBody(parts: {
  file?: { name: string; content: string | Buffer };
  srid?: string;
}): Promise<{ payload: Buffer; headers: Record<string, string> }> {
  const form = new FormData();
  if (parts.srid !== undefined) form.append("srid", parts.srid);
  if (parts.file) {
    form.append(
      "file",
      new Blob([new Uint8Array(Buffer.from(parts.file.content))]),
      parts.file.name,
    );
  }
  const response = new Response(form);
  return {
    payload: Buffer.from(await response.arrayBuffer()),
    headers: { "content-type": response.headers.get("content-type")! },
  };
}

/** Uploads a WGS84 file as that admin, then builds its overview directly. Returns the import ID. */
export async function readyImport(
  ctx: TestApp,
  organizationId: string,
  cookie: string,
  drains: { municipalId: string; longitude: number; latitude: number }[],
): Promise<string> {
  const body = await multipartBody({
    file: {
      name: "putten.geojson",
      content: JSON.stringify({
        type: "FeatureCollection",
        features: drains.map((d) => ({
          type: "Feature",
          properties: { id: d.municipalId },
          geometry: { type: "Point", coordinates: [d.longitude, d.latitude] },
        })),
      }),
    },
    srid: "4326",
  });
  const response = await ctx.app.inject({
    method: "POST",
    url: `/api/organizations/${organizationId}/drain-imports`,
    payload: body.payload,
    headers: { cookie, ...body.headers },
  });
  if (response.statusCode !== 201) throw new Error(`Upload failed: ${response.body}`);
  const { id } = response.json() as { id: string };
  await buildDrainImportOverview(ctx.t.db, id, { queueMail: ctx.mailQueue.queueMail });
  return id;
}
