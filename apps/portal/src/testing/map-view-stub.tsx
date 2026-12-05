import type { MapPosition, MapRef, MapTarget, MapViewProps } from "@padvinder/ui/map";
import { useImperativeHandle, useState, type ReactNode } from "react";
import { vi } from "vitest";

/** Every `easeTo` call of a stub map, so a test can see the map moved to a drain. */
export const stubEaseTo = vi.fn();

let mounts = 0;

let nextMapClick: MapPosition = { longitude: 5.175, latitude: 52.0322 };

/** The position the stub's button `Klik op de kaart` reports next. */
export function setNextMapClick(position: MapPosition): void {
  nextMapClick = position;
}

const key = (target: MapTarget | null | undefined) =>
  target ? `${target.kind}:${target.id}` : undefined;

/**
 * A stand-in for `MapView` in jsdom, where MapLibre cannot render: one button per drain
 * (`Put {id}`) and import change (`Wijziging {id}`), `onHover` on pointer enter and leave,
 * `onSelect` on click, `hovered` and `selected` as `data-hovered` and `data-selected`, and the
 * `instructions` as they are. `Wijs op de kaart` moves the pointer to the next click's position
 * (`onMapPointerMove`), and `data-preview` holds the preview line's number of coordinates.
 */
export function MapViewStub({
  drains = [],
  importChanges = [],
  transects = [],
  waypoints = [],
  hovered,
  selected,
  onHover,
  onSelect,
  onMapClick,
  onMapPointerMove,
  previewLine,
  children,
  instructions,
  ref,
  ariaLabel,
  legend = [],
}: MapViewProps) {
  // Which mount this is, so a test can tell a remount from a re-render.
  const [mountId] = useState(() => ++mounts);
  useImperativeHandle(
    ref,
    () => ({ easeTo: stubEaseTo, getZoom: () => 14 }) as unknown as MapRef,
    [],
  );
  const countDrains = (variant: string) => drains.filter((d) => d.variant === variant).length;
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
      data-waypoints={waypoints.length}
      data-preview={previewLine ? previewLine.line.length : "none"}
      data-drains-plain={countDrains("plain")}
      data-drains-numbered={countDrains("numbered")}
      data-drains-along={countDrains("along")}
      data-drains-muted={countDrains("muted")}
    >
      {drains.map((drain) => button("drain", drain.id, `Put ${drain.id}`))}
      {importChanges.map((change) => button("importChange", change.id, `Wijziging ${change.id}`))}
      {transects.map((transect) => button("transect", transect.id, `Traject ${transect.id}`))}
      {onMapClick && (
        <button type="button" onClick={() => onMapClick(nextMapClick, 1)}>
          Klik op de kaart
        </button>
      )}
      {onMapPointerMove && (
        <>
          <button type="button" onClick={() => onMapPointerMove(nextMapClick, 1)}>
            Wijs op de kaart
          </button>
          <button type="button" onClick={() => onMapPointerMove(null, 0)}>
            Verlaat de kaart
          </button>
        </>
      )}
      {legend.length > 0 && (
        <ul aria-label="Legenda">
          {legend.map((item) => (
            <li key={item.label}>{item.label}</li>
          ))}
        </ul>
      )}
      {instructions}
      {children}
    </div>
  );
}

/** A stand-in for `DrainPopup`: the number, its link, and a button that closes it. */
export function DrainPopupStub({
  drain,
  link,
  onClose,
}: {
  drain: { municipalId: string };
  link?: ReactNode;
  onClose(): void;
}): ReactNode {
  return (
    <div data-testid="drain-popup-stub">
      {drain.municipalId}
      {link}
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
