/** `{label}: ` and the whole link, opening in a new tab; or `{label}: niet ingesteld`. */
export function LinkLine({ label, url }: { label: string; url: string | null }) {
  return (
    <p className="text-lg text-muted-foreground">
      {label}:{" "}
      {url ? (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="break-all text-foreground underline underline-offset-4"
        >
          {url}
        </a>
      ) : (
        "niet ingesteld"
      )}
    </p>
  );
}
