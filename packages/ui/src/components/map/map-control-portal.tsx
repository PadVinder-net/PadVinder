import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useControl } from "react-map-gl/maplibre";

type Position = "top-left" | "bottom-right";

class PortalControl {
  readonly element = document.createElement("div");
  onAdd() {
    this.element.className = "maplibregl-ctrl";
    return this.element;
  }
  onRemove() {
    this.element.remove();
  }
}

/** Puts React children in a corner of the map, as a MapLibre control. */
export function MapControlPortal({
  position,
  children,
}: {
  position: Position;
  children: ReactNode;
}) {
  const control = useControl<PortalControl>(() => new PortalControl(), { position });
  return createPortal(children, control.element);
}
