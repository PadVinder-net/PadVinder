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
