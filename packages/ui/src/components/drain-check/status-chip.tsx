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

/** The text carries the meaning; the color only reinforces it. */
export function StatusChip({ status, className, ...props }: StatusChipProps) {
  return (
    <Badge
      variant="secondary"
      className={cn("px-3 py-1 text-sm", chipClasses[status], className)}
      {...props}
    >
      {routeStatusLabel(status)}
    </Badge>
  );
}
