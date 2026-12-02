import { MAP_COLORS } from "../map/map-colors";

export type LocationButtonProps = {
  state: "off" | "waiting" | "showing";
  onClick(): void;
};

/** The round "Mijn locatie" button on the map: a spinner while waiting, the icon filled with the dot's blue while showing. */
export function LocationButton({ state, onClick }: LocationButtonProps) {
  return (
    <button
      type="button"
      aria-label="Mijn locatie"
      aria-busy={state === "waiting"}
      aria-pressed={state === "showing"}
      onClick={onClick}
      className="inline-flex size-11 cursor-pointer items-center justify-center rounded-full bg-white! text-gray-700 shadow-md focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      {state === "waiting" ? (
        <span
          aria-hidden="true"
          className="size-5 animate-spin rounded-full border-2 border-gray-300"
          style={{ borderTopColor: MAP_COLORS.location }}
        />
      ) : (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-6"
          fill={state === "showing" ? MAP_COLORS.location : "none"}
          stroke={state === "showing" ? MAP_COLORS.location : "currentColor"}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 2v3M12 19v3M2 12h3M19 12h3" fill="none" />
          <circle cx="12" cy="12" r="6" />
          <circle cx="12" cy="12" r="2" fill={state === "showing" ? "#fff" : "currentColor"} />
        </svg>
      )}
    </button>
  );
}
