import { inArray, sql } from "drizzle-orm";
import type { Db } from "../client";
import { streetNetworkCells } from "../schema";

export const STREET_CELL_SIZE_DEGREES = 0.01;
export const STREET_MARGIN_M = 500;
const METERS_PER_DEGREE = 111_320;
const CELLS_PER_BLOCK = 4;

export type StreetCell = { cellX: number; cellY: number };
/** `[west, south, east, north]`, longitude before latitude. */
export type Bounds = [west: number, south: number, east: number, north: number];

// Rounding to 1e-7 degrees first keeps 5.17 in cell 517; Math.floor(5.17 * 100) is 516.
const cellIndex = (degrees: number) => Math.floor(Math.round(degrees * 1e7) / 1e5);

export function cellOf(position: { longitude: number; latitude: number }): StreetCell {
  return { cellX: cellIndex(position.longitude), cellY: cellIndex(position.latitude) };
}

const byCell = (a: StreetCell, b: StreetCell) => a.cellY - b.cellY || a.cellX - b.cellX;

/** Every cell touched by the box of ± `marginM` meters around each position, once, sorted. */
export function cellsAround(
  positions: readonly { longitude: number; latitude: number }[],
  marginM: number,
): StreetCell[] {
  const found = new Map<string, StreetCell>();
  for (const { longitude, latitude } of positions) {
    const latitudeMargin = marginM / METERS_PER_DEGREE;
    const longitudeMargin = marginM / (METERS_PER_DEGREE * Math.cos((latitude * Math.PI) / 180));
    const low = cellOf({
      longitude: longitude - longitudeMargin,
      latitude: latitude - latitudeMargin,
    });
    const high = cellOf({
      longitude: longitude + longitudeMargin,
      latitude: latitude + latitudeMargin,
    });
    for (let cellY = low.cellY; cellY <= high.cellY; cellY++) {
      for (let cellX = low.cellX; cellX <= high.cellX; cellX++) {
        found.set(`${cellX},${cellY}`, { cellX, cellY });
      }
    }
  }
  return [...found.values()].sort(byCell);
}

export function cellBounds(cell: StreetCell): Bounds {
  return [cell.cellX / 100, cell.cellY / 100, (cell.cellX + 1) / 100, (cell.cellY + 1) / 100];
}

/** One Overpass box per aligned block of 4 × 4 cells, around that block's given cells. */
export function requestBoxes(
  cells: readonly StreetCell[],
): { bounds: Bounds; cells: StreetCell[] }[] {
  const blocks = new Map<string, StreetCell[]>();
  for (const cell of [...cells].sort(byCell)) {
    const key = `${Math.floor(cell.cellY / CELLS_PER_BLOCK)},${Math.floor(cell.cellX / CELLS_PER_BLOCK)}`;
    blocks.set(key, [...(blocks.get(key) ?? []), cell]);
  }
  return [...blocks.values()].map((blockCells) => {
    const bounds = blockCells.map(cellBounds);
    return {
      bounds: [
        Math.min(...bounds.map((b) => b[0])),
        Math.min(...bounds.map((b) => b[1])),
        Math.max(...bounds.map((b) => b[2])),
        Math.max(...bounds.map((b) => b[3])),
      ] as Bounds,
      cells: blockCells,
    };
  });
}

/** The given cells that no fetch has loaded yet. */
export async function missingStreetCells(
  db: Db,
  cells: readonly StreetCell[],
): Promise<StreetCell[]> {
  if (cells.length === 0) return [];
  const loaded = await db
    .select({ cellX: streetNetworkCells.cellX, cellY: streetNetworkCells.cellY })
    .from(streetNetworkCells)
    .where(
      inArray(
        sql`(${streetNetworkCells.cellX}, ${streetNetworkCells.cellY})`,
        cells.map((cell) => sql`(${cell.cellX}, ${cell.cellY})`),
      ),
    );
  const have = new Set(loaded.map((cell) => `${cell.cellX},${cell.cellY}`));
  return cells.filter((cell) => !have.has(`${cell.cellX},${cell.cellY}`));
}
