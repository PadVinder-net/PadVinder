import type { MapRef, MapTarget, MapViewProps } from "@padvinder/ui/map";
import { useImperativeHandle, useState, type ReactNode } from "react";
import { vi } from "vitest";

/** Every `easeTo` call of a stub map, so a test can see the map moved to a drain. */
export const stubEaseTo = vi.fn();

let mounts = 0;

const key = (target: MapTarget | null | undefined) =>
  target ? `${target.kind}:${target.id}` : undefined;

/**
 * A stand-in for `MapView` in jsdom, where MapLibre cannot render: one button per drain
 * (`Put {id}`) and import change (`Wijziging {id}`), `onHover` on pointer enter and leave,
 * `onSelect` on click, and `hovered` and `selected` as `data-hovered` and `data-selected`.
 */
export function MapViewStub({
  drains = [],
  importChanges = [],
  hovered,
  selected,
  onHover,
  onSelect,
  children,
  ref,
  ariaLabel,
}: MapViewProps) {
  // Which mount this is, so a test can tell a remount from a re-render.
  const [mountId] = useState(() => ++mounts);
  useImperativeHandle(
    ref,
    () => ({ easeTo: stubEaseTo, getZoom: () => 14 }) as unknown as MapRef,
    [],
  );
  const button = (kind: MapTarget["kind"], id: string, label: string) => (
    <button
      key={`${kind}:${id}`}
      type="button"
      aria-label={label}
      onPointerEnter={() => onHover?.({ kind, id })}
      onPointerLeave={() => onHover?.(null)}
      onClick={() => onSelect?.({ kind, id })}
    />
  );
  return (
    <div
      role="region"
      aria-label={ariaLabel}
      data-testid="map-view-stub"
      data-mount={mountId}
      data-hovered={key(hovered)}
      data-selected={key(selected)}
    >
      {drains.map((drain) => button("drain", drain.id, `Put ${drain.id}`))}
      {importChanges.map((change) => button("importChange", change.id, `Wijziging ${change.id}`))}
      {children}
    </div>
  );
}

/** A stand-in for `DrainPopup`: the number, and a button that closes it. */
export function DrainPopupStub({
  drain,
  onClose,
}: {
  drain: { municipalId: string };
  onClose(): void;
}): ReactNode {
  return (
    <div data-testid="drain-popup-stub">
      {drain.municipalId}
      <button type="button" onClick={onClose}>
        Sluit popup
      </button>
    </div>
  );
}

/**
 * The module for `vi.mock("@padvinder/ui/map", ...)`: the real exports, with `MapView` and
 * `DrainPopup` replaced.
 */
export async function mapModuleWithStub() {
  const actual = await vi.importActual<typeof import("@padvinder/ui/map")>("@padvinder/ui/map");
  return { ...actual, MapView: MapViewStub, DrainPopup: DrainPopupStub };
}
