export const BACKUP_REASONS = ["nightly", "deploy", "manual"] as const;
export type BackupReason = (typeof BACKUP_REASONS)[number];

export function backupKeyTime(takenAt: Date): string {
  return takenAt
    .toISOString()
    .replace(/\.\d+Z$/, "Z")
    .replace(/[-:]/g, "");
}

export function backupObjectKey(environment: string, takenAt: Date, reason: BackupReason): string {
  return `${environment}/${backupKeyTime(takenAt)}-${reason}.dump.age`;
}

const KEY_PATTERN =
  /^([^/]+)\/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z-(nightly|deploy|manual)\.dump\.age$/;

export function parseBackupObjectKey(
  key: string,
): { environment: string; takenAt: Date; reason: BackupReason } | null {
  const match = KEY_PATTERN.exec(key);
  if (!match) return null;
  const [, environment, year, month, day, hour, minute, second, reason] = match;
  const takenAt = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`);
  if (Number.isNaN(takenAt.getTime())) return null;
  return { environment: environment!, takenAt, reason: reason as BackupReason };
}
