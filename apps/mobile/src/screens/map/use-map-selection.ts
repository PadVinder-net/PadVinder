import type { MapTarget } from "@padvinder/ui/map";
import { useCallback, useEffect, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";

/** What the map's address can open: a drain or a route. */
export type MapSelection = { kind: "drain" | "transect"; id: string };

/** The history state of an entry that a tap pushed to open a sheet. */
type SheetState = { sheet: true };

const isSheetEntry = (state: unknown) => (state as Partial<SheetState> | null)?.sheet === true;

/**
 * The selection of the Kaart tab when it was last shown, so switching tabs and back keeps it
 * (the maintainer, 6 December 2026). In memory only: a reload starts without one.
 */
let rememberedSelection: MapSelection | null = null;

/** Called when nobody is logged in, so the next person on this phone does not get it. */
export function forgetMapSelection(): void {
  rememberedSelection = null;
}

/**
 * The open sheet, kept in the address as `?drain=<id>` or `?transect=<id>`, so the phone's back
 * button closes it and a link can open one.
 *
 * - `open` pushes a history entry when no sheet is open, and replaces it when one is, so moving
 *   between sheets never needs more than one back.
 * - `close` goes back when a tap pushed the entry; otherwise (a link that opened the app here, or
 *   `replace`) it removes the parameter in place, so back does not leave the app.
 * - Opened without a selection in the address, it puts back the one the tab had when it was left,
 *   in place, so closing that sheet removes the parameter and back does not leave the tab.
 */
export function useMapSelection(): {
  selected: MapSelection | null;
  open(target: MapTarget): void;
  close(options?: { replace?: boolean }): void;
} {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const drain = params.get("drain");
  const transect = params.get("transect");
  const selected: MapSelection | null = drain
    ? { kind: "drain", id: drain }
    : transect
      ? { kind: "transect", id: transect }
      : null;

  const searchWith = useCallback(
    (target: MapSelection | null) => {
      const next = new URLSearchParams(params);
      next.delete("drain");
      next.delete("transect");
      if (target) next.set(target.kind, target.id);
      const search = next.toString();
      return search === "" ? "" : `?${search}`;
    },
    [params],
  );
  const hasSheet = selected !== null;
  const sheetEntry = isSheetEntry(location.state);

  // Read once, on the first render: the effect below overwrites the memory with this render's
  // empty selection before the restored one arrives.
  const restore = useRef(selected === null ? rememberedSelection : null);
  useEffect(() => {
    const target = restore.current;
    restore.current = null;
    if (target) void navigate({ search: searchWith(target) }, { replace: true });
  }, [navigate, searchWith]);
  useEffect(() => {
    rememberedSelection = drain
      ? { kind: "drain", id: drain }
      : transect
        ? { kind: "transect", id: transect }
        : null;
  }, [drain, transect]);

  const open = useCallback(
    (target: MapTarget) => {
      if (target.kind !== "drain" && target.kind !== "transect") return;
      const search = searchWith({ kind: target.kind, id: target.id });
      if (!hasSheet) {
        void navigate({ search }, { state: { sheet: true } satisfies SheetState });
      } else {
        // Keep the entry's state: a link's entry stays one, so closing it still replaces.
        void navigate({ search }, { replace: true, state: location.state });
      }
    },
    [searchWith, hasSheet, navigate, location.state],
  );

  const close = useCallback(
    ({ replace = false }: { replace?: boolean } = {}) => {
      if (!hasSheet) return;
      if (!replace && sheetEntry) void navigate(-1);
      else void navigate({ search: searchWith(null) }, { replace: true });
    },
    [hasSheet, sheetEntry, navigate, searchWith],
  );

  return { selected, open, close };
}
