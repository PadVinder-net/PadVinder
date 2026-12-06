import { Spinner } from "../../components/spinner";

/** The Kaart tab's spinner: while the map's code loads on a cold start, and while its data loads.
 *  Its own small module, so the router can show it without loading MapLibre. */
export function MapSpinner() {
  return <Spinner label="De kaart laadt" className="p-8" />;
}
