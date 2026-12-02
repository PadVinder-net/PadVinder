/** The Kaart tab's spinner: while the map's code loads on a cold start, and while its data loads.
 *  Its own small module, so the router can show it without loading MapLibre. */
export function MapSpinner() {
  return (
    <div role="status" aria-label="De kaart laadt" className="flex justify-center p-8">
      <span
        aria-hidden="true"
        className="size-8 animate-spin rounded-full border-4 border-gray-300 border-t-primary"
      />
    </div>
  );
}
