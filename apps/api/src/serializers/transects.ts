import { ALONG_TRANSECT_M, apiErrorCodes, type Transect } from "@padvinder/contracts";
import type { TransectError, TransectRecord } from "@padvinder/db";
import { apiError, type ApiError } from "../errors";

/** The transect as the API shows it; `mayEdit` is the route's decision for this actor. */
export const toTransect = (record: TransectRecord, mayEdit: boolean): Transect => ({
  id: record.id,
  organizationId: record.organizationId,
  workingGroup: record.workingGroup,
  kind: record.kind,
  name: record.name,
  color: record.color,
  active: record.active,
  lengthM: record.lengthM,
  line: record.line,
  waypoints: record.waypoints,
  drains: record.drains,
  alongDrains: record.alongDrains,
  updatedAt: record.updatedAt,
  mayEdit,
  checkStatus: record.checkStatus,
  runningRounds: record.runningRounds,
});

const drainIssues = (indexes: number[] | undefined, message: string, code?: string) =>
  (indexes ?? []).map((i) => ({
    path: `route.drainIds.${i}`,
    message,
    ...(code === undefined ? {} : { code }),
  }));

/**
 * The API answer for a `TransectError`. An unknown drain and a drain of another organization give
 * the same answer, so it says nothing about the other organization.
 */
export function transectErrorToApiError(error: TransectError): ApiError {
  switch (error.code) {
    case "transect_not_found":
      return apiError(404, apiErrorCodes.notFound, "Not found");
    case "working_group_not_found":
      return apiError(400, apiErrorCodes.invalidRequest, "No working group of this organization", [
        { path: "workingGroupId", message: "No working group of this organization" },
      ]);
    case "name_taken":
      return apiError(409, apiErrorCodes.nameTaken, "Another transect has this name", [
        { path: "name", message: "Another transect of the working group has this name" },
      ]);
    case "transect_changed":
      return apiError(
        409,
        apiErrorCodes.transectChanged,
        "The transect changed since it was opened; nothing was saved",
      );
    case "unknown_drains":
      return apiError(
        400,
        apiErrorCodes.invalidRequest,
        "A drain of the route is not a drain of this organization",
        drainIssues(error.indexes, "Not a drain of this organization"),
      );
    case "drain_not_along_line":
      return apiError(
        400,
        apiErrorCodes.drainNotAlongLine,
        "A drain of the route is too far from its line",
        drainIssues(
          error.indexes,
          `More than ${ALONG_TRANSECT_M} m from the line`,
          apiErrorCodes.drainNotAlongLine,
        ),
      );
    case "invalid_line":
      return apiError(400, apiErrorCodes.invalidRequest, "The line cannot be a transect", [
        {
          path: "route.line",
          message: error.line === "too_long" ? "The line is too long" : "The line has no length",
        },
      ]);
    default: {
      const unreachable: never = error.code;
      throw new Error(`Unknown transect error ${String(unreachable)}`);
    }
  }
}
