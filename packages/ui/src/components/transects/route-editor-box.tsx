import { TextButton } from "../text-button";

export type RouteEditorBoxProps = {
  status: "loading" | "ready" | "failed";
  canUndo: boolean;
  onUndo(): void;
  onStartOver(): void;
  onRetry(): void;
  /** Why the last click was refused (a limit), shown under the instructions. */
  limitMessage?: string;
};

export function RouteEditorBox({
  status,
  canUndo,
  onUndo,
  onStartOver,
  onRetry,
  limitMessage,
}: RouteEditorBoxProps) {
  const ready = status === "ready";
  if (status === "failed") {
    // A failure takes over the box: the instructions and buttons do nothing without the network.
    return (
      <div
        data-route-editor={status}
        className="flex max-w-sm flex-col items-start gap-1 rounded-md bg-background/95 p-3 text-base shadow-md"
      >
        <p role="alert" className="font-medium text-destructive">
          De straten en paden konden niet laden.
        </p>
        <TextButton onClick={onRetry}>Probeer opnieuw</TextButton>
      </div>
    );
  }
  return (
    <div
      data-route-editor={status}
      className="flex max-w-sm flex-col gap-1 rounded-md bg-background/95 p-3 text-base shadow-md"
    >
      <p>
        Klik op de kaart om punten te zetten. De lijn volgt straten en paden. Waar geen weg is,
        trekt hij een rechte lijn.
      </p>
      {limitMessage ? (
        <p role="status" className="font-medium text-destructive">
          {limitMessage}
        </p>
      ) : null}
      {status === "loading" ? <p>Straten en paden laden…</p> : null}
      <div className="flex gap-2">
        <TextButton onClick={onUndo} disabled={!ready || !canUndo}>
          Ongedaan maken
        </TextButton>
        <TextButton onClick={onStartOver} disabled={!ready}>
          Opnieuw
        </TextButton>
      </div>
    </div>
  );
}
