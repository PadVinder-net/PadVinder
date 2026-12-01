import multipart from "@fastify/multipart";
import {
  apiErrorCodes,
  drainImportMapQuerySchema,
  drainImportMapResponseSchema,
  drainImportRowsQuerySchema,
  drainImportRowsResponseSchema,
  drainImportSchema,
  MAX_DRAIN_FILE_BYTES,
  SUPPORTED_DRAIN_SRIDS,
  type DrainImport,
  type DrainImportMapResponse,
  type DrainImportRowsResponse,
  type DrainSrid,
} from "@padvinder/contracts";
import {
  applyDrainImport,
  createDrainImport,
  discardDrainImport,
  getDrainImport,
  InvalidCursorError,
  listDrainImportMap,
  listDrainImportRows,
  organizationExists,
  retryDrainImport,
  type Db,
  type DrainImportRecord,
  type QueueDrainImport,
} from "@padvinder/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { apiError, errorResponses } from "../errors";
import { authorize } from "../permissions/rules";
import { toDrainImport } from "../serializers/drains";

const organizationParamsSchema = z.object({ organizationId: z.uuid() });
const importParamsSchema = z.object({ drainImportId: z.uuid() });

const notFound = () => apiError(404, apiErrorCodes.notFound, "Not found");
const closed = () => apiError(409, apiErrorCodes.importClosed, "The import is closed");

const tooLarge = () =>
  apiError(400, apiErrorCodes.invalidDrainFile, "The file is too large", [
    { path: "file", code: "too_large", message: "The file is too large" },
  ]);

/** The routes that upload, read, retry, discard and apply a drain import. */
export const drainImportRoutes: FastifyPluginAsyncZod<{
  db: Db;
  queueDrainImport: QueueDrainImport;
}> = async (app, { db, queueDrainImport }) => {
  await app.register(multipart, {
    limits: { fileSize: MAX_DRAIN_FILE_BYTES, files: 1, fields: 1, parts: 2 },
  });

  /** Loads an import and checks the actor may see it; 404 for anyone who may not. */
  const loadImport = async (
    request: { actor?: Parameters<typeof authorize>[0]; params: { drainImportId: string } },
    apply: boolean,
  ): Promise<DrainImportRecord> => {
    const record = await getDrainImport(db, request.params.drainImportId);
    if (!record) throw notFound();
    authorize(request.actor!, {
      action: "drain.import",
      target: { organizationId: record.organizationId },
      apply,
    });
    return record;
  };

  app.post(
    "/organizations/:organizationId/drain-imports",
    {
      preHandler: app.requireActor,
      bodyLimit: MAX_DRAIN_FILE_BYTES + 1024 * 1024,
      schema: {
        operationId: "createDrainImport",
        summary: "Upload a GeoJSON file of drains; the overview is made in the background",
        description:
          "multipart/form-data with the part `file` (the GeoJSON file) and optionally `srid` (4326, 28992 or 4258), for a file that names no coordinate system.",
        consumes: ["multipart/form-data"],
        params: organizationParamsSchema,
        response: { 201: drainImportSchema, ...errorResponses(400, 401, 403, 404, 413) },
      },
    },
    async (request, reply): Promise<DrainImport> => {
      const { organizationId } = request.params;
      const actor = request.actor!;
      authorize(actor, { action: "drain.import", target: { organizationId }, apply: false });
      if (!(await organizationExists(db, organizationId))) throw notFound();

      let srid: DrainSrid | undefined;
      let file: { name: string; content: Buffer } | undefined;
      try {
        for await (const part of request.parts()) {
          if (part.type === "file") {
            if (part.fieldname === "file" && !file) {
              file = { name: part.filename, content: await part.toBuffer() };
            } else {
              part.file.resume();
            }
          } else if (part.fieldname === "srid") {
            // Compared as text, so "4.326e3" and "0x10E6" are refused, not read as numbers.
            const value = String(part.value).trim();
            const found = SUPPORTED_DRAIN_SRIDS.find((s) => String(s) === value);
            if (found === undefined) {
              throw apiError(400, apiErrorCodes.invalidRequest, "Unsupported coordinate system", [
                { path: "srid", message: "Not a supported coordinate system" },
              ]);
            }
            srid = found;
          }
        }
      } catch (error) {
        if (error instanceof app.multipartErrors.RequestFileTooLargeError) throw tooLarge();
        throw error;
      }
      if (!file) {
        throw apiError(400, apiErrorCodes.invalidDrainFile, "No file in the request", [
          { path: "file", code: "not_geojson", message: "No file in the request" },
        ]);
      }

      const result = await createDrainImport(
        db,
        {
          organizationId,
          createdBy: actor.userId,
          fileName: file.name,
          file: file.content,
          srid,
        },
        { queueDrainImport },
      );
      if (result.outcome === "invalid_file") {
        throw apiError(
          400,
          apiErrorCodes.invalidDrainFile,
          "The file cannot be imported",
          result.issues,
        );
      }
      if (result.outcome === "coordinate_system_required") {
        throw apiError(
          400,
          apiErrorCodes.coordinateSystemRequired,
          "The file names no coordinate system",
          [{ path: "srid", message: "Name the coordinate system" }],
        );
      }
      reply.code(201);
      return toDrainImport(result.drainImport);
    },
  );

  app.get(
    "/drain-imports/:drainImportId",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "getDrainImport",
        summary: "One drain import",
        params: importParamsSchema,
        response: { 200: drainImportSchema, ...errorResponses(400, 401, 403, 404) },
      },
    },
    async (request): Promise<DrainImport> => toDrainImport(await loadImport(request, false)),
  );

  app.get(
    "/drain-imports/:drainImportId/rows",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "listDrainImportRows",
        summary: "One page of an import's rows in natural order of the municipal number",
        params: importParamsSchema,
        querystring: drainImportRowsQuerySchema,
        response: { 200: drainImportRowsResponseSchema, ...errorResponses(400, 401, 403, 404) },
      },
    },
    async (request): Promise<DrainImportRowsResponse> => {
      const record = await loadImport(request, false);
      if (record.status !== "ready" && record.status !== "applied") {
        return { rows: [], nextCursor: null };
      }
      try {
        return await listDrainImportRows(db, { drainImportId: record.id, ...request.query });
      } catch (error) {
        if (error instanceof InvalidCursorError) {
          throw apiError(400, apiErrorCodes.invalidRequest, "Invalid cursor", [
            { path: "cursor", message: "Not a cursor this list gave" },
          ]);
        }
        throw error;
      }
    },
  );

  app.get(
    "/drain-imports/:drainImportId/map",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "listDrainImportMap",
        summary: "Every matching row of an import as a change for the map",
        params: importParamsSchema,
        querystring: drainImportMapQuerySchema,
        response: { 200: drainImportMapResponseSchema, ...errorResponses(400, 401, 403, 404) },
      },
    },
    async (request): Promise<DrainImportMapResponse> => {
      const record = await loadImport(request, false);
      if (record.status !== "ready" && record.status !== "applied") return { changes: [] };
      return {
        changes: await listDrainImportMap(db, { drainImportId: record.id, ...request.query }),
      };
    },
  );

  app.post(
    "/drain-imports/:drainImportId/retry",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "retryDrainImport",
        summary: "Prepare a failed import again",
        params: importParamsSchema,
        response: { 200: drainImportSchema, ...errorResponses(400, 401, 403, 404, 409) },
      },
    },
    async (request): Promise<DrainImport> => {
      const record = await loadImport(request, false);
      const result = await retryDrainImport(db, record.id, { queueDrainImport });
      if (result.outcome === "not_found") throw notFound();
      if (result.outcome === "closed") throw closed();
      return toDrainImport(result.drainImport);
    },
  );

  app.post(
    "/drain-imports/:drainImportId/discard",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "discardDrainImport",
        summary: "Throw an import away before it is applied",
        params: importParamsSchema,
        response: { 200: drainImportSchema, ...errorResponses(400, 401, 403, 404, 409) },
      },
    },
    async (request): Promise<DrainImport> => {
      const record = await loadImport(request, false);
      const result = await discardDrainImport(db, record.id);
      if (result.outcome === "not_found") throw notFound();
      if (result.outcome === "closed") throw closed();
      return toDrainImport(result.drainImport);
    },
  );

  app.post(
    "/drain-imports/:drainImportId/apply",
    {
      preHandler: app.requireActor,
      schema: {
        operationId: "applyDrainImport",
        summary: "Apply a ready overview: add the new drains and change the changed ones",
        params: importParamsSchema,
        response: { 200: drainImportSchema, ...errorResponses(400, 401, 403, 404, 409) },
      },
    },
    async (request): Promise<DrainImport> => {
      const record = await loadImport(request, true);
      const result = await applyDrainImport(
        db,
        { drainImportId: record.id },
        { kind: "user", userId: request.actor!.userId },
        { queueDrainImport },
      );
      switch (result.outcome) {
        case "not_found":
          throw notFound();
        case "outdated":
          throw apiError(
            409,
            apiErrorCodes.importOutdated,
            "The drains changed since the overview",
          );
        case "not_ready":
          throw apiError(409, apiErrorCodes.importNotReady, "The overview is not ready");
        case "closed":
          throw closed();
        case "applied":
        case "already_applied":
          return toDrainImport(result.drainImport);
        default: {
          const unreachable: never = result;
          throw new Error(`Unhandled outcome ${JSON.stringify(unreachable)}`);
        }
      }
    },
  );
};
