import type { MapRef, MapTarget, MapViewProps } from "@padvinder/ui/map";
import { useEffect, useImperativeHandle, useRef } from "react";
import { vi } from "vitest";

/** The stub map's methods, so a test can see what the screen asked of the map. */
export const stubEaseTo = vi.fn();
export const stubFitBounds = vi.fn();
export const stubOn = vi.fn();
export const stubOff = vi.fn();
/** Where the stub map's center is, for `getCenter`. */
export const stubCenter = { lng: 5.1741, lat: 52.0321 };

/** The handler the screen registered for `type` with the stub map's `on`, if any. */
export function stubListener(type: string): (() => void) | undefined {
  return stubOn.mock.calls.findLast(([name]) => name === type)?.[1] as (() => void) | undefined;
}

const key = (target: MapTarget | null | undefined) =>
  target ? `${target.kind}:${target.id}` : undefined;

/**
 * The app's stand-in for `MapView` in jsdom, where MapLibre cannot render: one button per drain
 * (`Put {id}`, with `data-next` for the next drain) and transect (`Traject {id}`) calling `onSelect`, `Lege kaart` calling
 * `onBackgroundClick`, `selected`, `location`, `view`, `confineTo` and `bottomInset` as data
 * attributes, and the `controls` as they are. `onLoad` is called once mounted. The ref's `easeTo`,
 * `fitBounds`, `on` and `off` are spies; `getZoom` is 16, the container 390 by 300 pixels, and
 * `getMap` a map without sources.
 */
export function MapViewStub({
  drains = [],
  transects = [],
  selected,
  onSelect,
  onBackgroundClick,
  location,
  view,
  bottomInset,
  controls,
  ariaLabel,
  confineTo,
  onLoad,
  ref,
}: MapViewProps) {
  useImperativeHandle(
    ref,
    () =>
      ({
        easeTo: stubEaseTo,
        fitBounds: stubFitBounds,
        getContainer: () => ({ clientWidth: 390, clientHeight: 300 }),
        getMap: () => ({ getSource: () => undefined }),
        getZoom: () => 16,
        getCenter: () => stubCenter,
        on: stubOn,
        off: stubOff,
      }) as unknown as MapRef,
    [],
  );
  const loaded = useRef(onLoad);
  useEffect(() => loaded.current?.(), []);
  const button = (kind: MapTarget["kind"], id: string, label: string, next?: boolean) => (
    <button
      key={`${kind}:${id}`}
      type="button"
      aria-label={label}
      data-next={next ? "true" : undefined}
      onClick={() => onSelect?.({ kind, id })}
    />
  );
  return (
    <div
      role="region"
      aria-label={ariaLabel}
      data-testid="map-view-stub"
      data-selected={key(selected)}
      data-location={location ? "shown" : "none"}
      data-view={JSON.stringify(view)}
      data-confine-to={confineTo ? JSON.stringify(confineTo) : undefined}
      data-bottom-inset={bottomInset}
    >
      {drains.map((drain) => button("drain", drain.id, `Put ${drain.id}`, drain.next))}
      {transects.map((transect) => button("transect", transect.id, `Traject ${transect.id}`))}
      <button type="button" onClick={() => onBackgroundClick?.()}>
        Lege kaart
      </button>
      {controls}
    </div>
  );
}

/** The module for `vi.mock("@padvinder/ui/map", ...)`: the real exports, with `MapView` replaced. */
export async function mapModuleWithStub() {
  const actual = await vi.importActual<typeof import("@padvinder/ui/map")>("@padvinder/ui/map");
  return { ...actual, MapView: MapViewStub };
}
