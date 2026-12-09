import { getVersionOptions } from "@padvinder/api-client";
import { EnvironmentRibbon } from "@padvinder/ui";
import { useQuery } from "@tanstack/react-query";

/** The ribbon on staging. The environment comes from the API: one release runs on both. */
export function StagingRibbon() {
  const { data } = useQuery(getVersionOptions());
  return <EnvironmentRibbon environment={data?.environment} compact />;
}
