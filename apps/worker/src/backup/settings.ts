export const BACKUP_SETTING_NAMES = [
  "BACKUP_S3_ENDPOINT",
  "BACKUP_S3_REGION",
  "BACKUP_S3_BUCKET",
  "BACKUP_S3_ACCESS_KEY_ID",
  "BACKUP_S3_SECRET_ACCESS_KEY",
  "BACKUP_AGE_RECIPIENT",
] as const;

export type BackupSettings = {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  ageRecipient: string;
};

// X25519 only: the `age` program in Debian 12 and Ubuntu 24.04 (1.1.1) cannot open
// post-quantum files. Repeated in infra/alwaysdata/src/config.ts, keep in step.
export function isAgeRecipient(value: string): boolean {
  return /^age1[02-9ac-hj-np-z]{58}$/.test(value);
}

function isHttpsOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      (url.pathname === "/" || url.pathname === "") &&
      url.search === "" &&
      url.hash === "" &&
      url.username === "" &&
      url.password === ""
    );
  } catch {
    return false;
  }
}

const printable = (value: string) => /^[\x21-\x7e]+$/.test(value);

const VALID: Record<(typeof BACKUP_SETTING_NAMES)[number], (value: string) => boolean> = {
  BACKUP_S3_ENDPOINT: isHttpsOrigin,
  BACKUP_S3_REGION: (v) => /^[a-z0-9-]+$/.test(v),
  // B2 allows upper case in bucket names, unlike AWS (found by the maintainer, 6 December 2026).
  // Repeated in infra/alwaysdata/src/config.ts; keep the two in step.
  BACKUP_S3_BUCKET: (v) => /^[A-Za-z0-9][A-Za-z0-9-]{4,61}[A-Za-z0-9]$/.test(v),
  BACKUP_S3_ACCESS_KEY_ID: printable,
  BACKUP_S3_SECRET_ACCESS_KEY: printable,
  BACKUP_AGE_RECIPIENT: isAgeRecipient,
};

export function readBackupSettings(
  source: Record<string, string | undefined>,
):
  | { status: "off" }
  | { status: "incomplete"; problems: string[] }
  | { status: "on"; settings: BackupSettings } {
  const values = BACKUP_SETTING_NAMES.map((name) => [name, source[name] || undefined] as const);
  if (values.every(([, value]) => value === undefined)) return { status: "off" };

  const problems: string[] = [];
  for (const [name, value] of values) {
    if (value === undefined) problems.push(`${name}: missing`);
    else if (!VALID[name](value)) problems.push(`${name}: invalid`);
  }
  if (problems.length > 0) return { status: "incomplete", problems };

  const get = (name: (typeof BACKUP_SETTING_NAMES)[number]) => source[name]!;
  return {
    status: "on",
    settings: {
      endpoint: get("BACKUP_S3_ENDPOINT"),
      region: get("BACKUP_S3_REGION"),
      bucket: get("BACKUP_S3_BUCKET"),
      accessKeyId: get("BACKUP_S3_ACCESS_KEY_ID"),
      secretAccessKey: get("BACKUP_S3_SECRET_ACCESS_KEY"),
      ageRecipient: get("BACKUP_AGE_RECIPIENT"),
    },
  };
}
