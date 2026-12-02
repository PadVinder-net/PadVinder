export type MapNoticeProps = {
  children: string;
  onClose(): void;
};

/** A bar over the map with a short message; the app has no toaster. */
export function MapNotice({ children, onClose }: MapNoticeProps) {
  return (
    <div
      role="status"
      className="flex items-start justify-between gap-2 rounded-lg bg-white py-1 pr-1 pl-4 text-base shadow-md"
    >
      <p className="pt-2.5">{children}</p>
      <button
        type="button"
        aria-label="Sluit"
        onClick={onClose}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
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
      </button>
    </div>
  );
}
