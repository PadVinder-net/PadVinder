import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useControl } from "react-map-gl/maplibre";

type Position = "top-left" | "bottom-right";

class PortalControl {
  readonly element = document.createElement("div");
  readonly className: string | undefined;
  constructor(className: string | undefined) {
    this.className = className;
  }
  onAdd() {
    this.element.className = this.className
      ? `maplibregl-ctrl ${this.className}`
      : "maplibregl-ctrl";
    return this.element;
  }
  onRemove() {
    this.element.remove();
  }
}

/** Puts React children in a corner of the map, as a MapLibre control. */
export function MapControlPortal({
  position,
  className,
  children,
}: {
  position: Position;
  /** Classes of the control's own element, read once when it is added. */
  className?: string;
  children: ReactNode;
}) {
  const control = useControl<PortalControl>(() => new PortalControl(className), { position });
  return createPortal(children, control.element);
}
