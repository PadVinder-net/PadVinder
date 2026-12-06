/**
 * The URL of a drain type's video. `DRAIN_TYPE_INSTRUCTIONS` names the file; it lives in
 * `apps/mobile/public/drain-types/`, served under the app's base path, so a round's address
 * never changes where it is looked for.
 */
export function drainTypeVideoUrl(file: string): string {
  return `${import.meta.env.BASE_URL}drain-types/${file}`;
}
