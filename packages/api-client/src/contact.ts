import { useQuery } from "@tanstack/react-query";
import { getContactOptions } from "./generated/@tanstack/react-query.gen";

/**
 * The links of the person's organizations and working groups. They change rarely, so every opening
 * of Meer reads them again instead of following a live event.
 */
export function useContact() {
  return useQuery({ ...getContactOptions(), refetchOnMount: "always" });
}
