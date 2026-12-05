import type * as React from "react";
import type { DrainStatus, RouteStatus } from "@padvinder/contracts";
import { routeStatusLabel } from "../../lib/drain-checks";
import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";

export type StatusChipProps = { status: DrainStatus | RouteStatus } & React.ComponentProps<"span">;

const chipClasses: Record<DrainStatus | RouteStatus, string> = {
  due: "bg-destructive text-white",
  beingWalked: "bg-blue-800 text-white",
  canRecheck: "bg-muted text-foreground",
  recentlyChecked: "bg-muted text-foreground",
};

/**
 * The text carries the meaning; the color only reinforces it. The chip takes the font size and
 * line height of the text around it, so it is never taller than a line (the maintainer, 5
 * December 2026); give it no size of its own where it is used.
 */
export function StatusChip({ status, className, ...props }: StatusChipProps) {
  return (
    <Badge
      variant="secondary"
      className={cn(
        "px-2 py-0 text-[length:inherit] leading-[inherit]",
        chipClasses[status],
        className,
      )}
      {...props}
    >
      {routeStatusLabel(status)}
    </Badge>
  );
}
