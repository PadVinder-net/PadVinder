import { Dialog as DialogPrimitive } from "radix-ui";
import { useRef, type ReactNode } from "react";

export type BottomSheetProps = {
  title: string;
  onClose(): void;
  children: ReactNode;
};

/**
 * A sheet over the lower part of the screen, tab bar included, with a darkened backdrop. As high
 * as its content, at most 85% of the screen, scrolling inside. It closes through Sluit, the
 * Escape key and a tap on the backdrop. Mount it to open it.
 *
 * On opening, focus goes to the sheet itself, as in Modal, so no button shows a focus ring.
 */
export function BottomSheet({ title, onClose, children }: BottomSheetProps) {
  const content = useRef<HTMLDivElement>(null);
  return (
    <DialogPrimitive.Root open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <DialogPrimitive.Content
          ref={content}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            content.current?.focus();
          }}
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col rounded-t-2xl bg-background px-3 pb-[calc(1rem+env(safe-area-inset-bottom))] text-foreground shadow-[0_-2px_12px_rgba(0,0,0,0.2)] outline-none"
        >
          <div
            aria-hidden="true"
            className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-gray-300"
          />
          <div className="flex shrink-0 items-start justify-between gap-2">
            <DialogPrimitive.Title className="pt-2.5 pl-2.5 text-xl leading-snug font-semibold">
              {title}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close
              aria-label="Sluit"
              className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="size-6"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </DialogPrimitive.Close>
          </div>
          <div className="min-h-0 overflow-y-auto px-2.5">{children}</div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
