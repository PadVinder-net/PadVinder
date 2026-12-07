import type { BackupSecrets, LoginSecrets, MonitoringSecrets } from "./env-file.ts";
import {
  mailFromAddress,
  smtpHost,
  sshHost,
  sshUser,
  type EnvironmentName,
} from "./environments.ts";
import type { SshIdentity } from "./remote.ts";

export type InfraConfig = {
  environment: EnvironmentName;
  account: string;
  apiKey: string;
  /** Only when requested: provisioning writes it to the env file, deploys do not need it. */
  databasePassword?: string;
  /** Only when requested, like the database password. */
  login?: LoginSecrets;
  /** Only when requested, like the database password. */
  monitoring?: MonitoringSecrets;
  /** Only when requested, like the database password. */
  backup?: BackupSecrets;
  /** Only when requested. */
  ssh?: { host: string; user: string; identity: SshIdentity; knownHostsFile: string };
};

const accountPattern = /^[a-z0-9][a-z0-9_-]*$/;

/** The env file's secrets besides the database password, in the order errors name them. */
const envFileSecretNames = [
  "AUTH_SECRET",
  "SMTP_USER",
  "SMTP_PASSWORD",
  "SENTRY_DSN",
  "SENTRY_BROWSER_DSN",
] as const;
/** The backup settings, required in production only: staging's database is not backed up. */
const backupSecretNames = [
  "BACKUP_S3_ENDPOINT",
  "BACKUP_S3_REGION",
  "BACKUP_S3_BUCKET",
  "BACKUP_S3_ACCESS_KEY_ID",
  "BACKUP_S3_SECRET_ACCESS_KEY",
  "BACKUP_AGE_RECIPIENT",
] as const;
/** The API refuses a shorter AUTH_SECRET (apps/api/src/env.ts). */
const authSecretMinLength = 32;
/**
 * What Node's --env-file reads back unchanged from an unquoted value: printable ASCII
 * without spaces, quotes, backslashes and `#` (a comment). Tested in env-file.test.ts.
 */
const envFileValuePattern = /^[\x21-\x7e]+$/;
const envFileUnsafePattern = /["#'\\`]/;

/**
 * Whether a value is an https Sentry DSN: a public key (the user name), a host and a numeric
 * project ID as the last path segment, without a query or fragment. The same rule as `parseDsn`
 * in packages/monitoring/src/dsn.ts, which the services apply at start (a URL that is no DSN would
 * leave them without error tracking); duplicated because this code runs with plain node and
 * cannot load that package. Keep the two in step.
 */
export function isHttpsDsn(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.search === "" &&
    url.hash === "" &&
    !value.includes("?") &&
    !value.includes("#") &&
    /^\w+$/.test(url.username) &&
    /^\d+$/.test(url.pathname.split("/").pop() ?? "")
  );
}

/**
 * Whether a value is an X25519 `age` recipient. The same rule as `isAgeRecipient` in
 * apps/worker/src/backup/settings.ts, which the worker applies at start; duplicated because this
 * code runs with plain node and cannot load that package. Keep the two in step.
 */
export function isAgeRecipient(value: string): boolean {
  return /^age1[02-9ac-hj-np-z]{58}$/.test(value);
}

/**
 * Whether a value is an https origin: no user, path, query or fragment. The worker's endpoint rule
 * in apps/worker/src/backup/settings.ts; keep the two in step (this one is stricter: it also
 * refuses a trailing `?`).
 */
function isHttpsOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.pathname === "/" &&
      url.search === "" &&
      url.hash === "" &&
      url.username === "" &&
      url.password === "" &&
      !value.includes("?") &&
      !value.includes("#")
    );
  } catch {
    return false;
  }
}

/**
 * Whether SMTP_USER cannot send as `mailFrom`: Alwaysdata's SMTP server sends only as the
 * mailbox it logs in as. Another mail service may use a login that is not an address.
 */
export function senderDiffersFromMailbox(host: string, smtpUser: string): boolean {
  return (
    host.endsWith(".alwaysdata.net") && smtpUser.toLowerCase() !== mailFromAddress.toLowerCase()
  );
}

/**
 * Reads the infrastructure settings from environment variables, under the same names as the
 * GitHub secrets and variables. Errors name the variables, never their values.
 */
export function loadInfraConfig(
  source: Record<string, string | undefined>,
  environment: EnvironmentName,
  options: { envFileSecrets?: boolean; ssh?: boolean } = {},
): InfraConfig {
  // The database password, the login secrets, the Sentry DSN and (production only) the backup settings go into the env file together:
  // provisioning never writes a file without them, because the API refuses to start without
  // the login secrets, and the services would run without error tracking without the DSN.
  const wantSecrets = options.envFileSecrets ?? true;
  const wantSsh = options.ssh ?? true;
  const wantBackup = wantSecrets && environment === "production";
  const required = [
    "ALWAYSDATA_ACCOUNT",
    "ALWAYSDATA_API_KEY",
    ...(wantSecrets ? ["DATABASE_PASSWORD", ...envFileSecretNames] : []),
    ...(wantBackup ? backupSecretNames : []),
    ...(wantSsh ? ["SSH_KNOWN_HOSTS_FILE"] : []),
  ];
  const value = (name: string) => source[name] ?? "";
  const missing = required.filter((name) => value(name) === "");
  // The key comes from DEPLOY_SSH_KEY_FILE when it is set (local runs), otherwise from the
  // ssh-agent in DEPLOY_SSH_AGENT_SOCK (CI loads the key into a dedicated agent). Never from
  // SSH_AUTH_SOCK: that is usually a personal agent, and a run must not use it by accident.
  const keyFile = value("DEPLOY_SSH_KEY_FILE");
  const agentSocket = value("DEPLOY_SSH_AGENT_SOCK");
  if (wantSsh && keyFile === "" && agentSocket === "") {
    missing.push("DEPLOY_SSH_AGENT_SOCK or DEPLOY_SSH_KEY_FILE");
  }
  if (missing.length > 0) {
    throw new Error(`Set these environment variables: ${missing.join(", ")}`);
  }

  const account = value("ALWAYSDATA_ACCOUNT");
  if (!accountPattern.test(account)) {
    throw new Error(
      "ALWAYSDATA_ACCOUNT may hold only lowercase letters, digits, - and _, and must start with a letter or digit",
    );
  }

  const config: InfraConfig = { environment, account, apiKey: value("ALWAYSDATA_API_KEY") };
  if (wantSecrets) {
    for (const name of wantBackup
      ? [...envFileSecretNames, ...backupSecretNames]
      : envFileSecretNames) {
      const secret = value(name);
      if (!envFileValuePattern.test(secret) || envFileUnsafePattern.test(secret)) {
        throw new Error(
          `${name} may hold only printable ASCII characters, without spaces, quotes, backslashes or #: the env file on the server cannot carry them`,
        );
      }
    }
    if (value("AUTH_SECRET").length < authSecretMinLength) {
      throw new Error(
        `AUTH_SECRET must have at least ${authSecretMinLength} characters, or the API does not start; make one with openssl rand -hex 32`,
      );
    }
    if (senderDiffersFromMailbox(smtpHost(account), value("SMTP_USER"))) {
      throw new Error(
        "SMTP_USER must be the mailbox address in mailFrom (src/environments.ts): Alwaysdata's SMTP server sends only as the mailbox it logs in as",
      );
    }
    if (!isHttpsDsn(value("SENTRY_DSN"))) {
      throw new Error(
        "SENTRY_DSN must be the DSN of the server Sentry project, https://<key>@<host>/<project ID> (Sentry: Settings, Projects, padvinder-server, Client Keys), or the services do not start",
      );
    }
    if (!isHttpsDsn(value("SENTRY_BROWSER_DSN"))) {
      throw new Error(
        "SENTRY_BROWSER_DSN must be the DSN of the browser Sentry project, https://<key>@<host>/<project ID> (Sentry: Settings, Projects, padvinder-browser, Client Keys), or the tunnel and the problem reports do not reach Sentry",
      );
    }
    if (wantBackup) {
      if (!isHttpsOrigin(value("BACKUP_S3_ENDPOINT"))) {
        throw new Error(
          "BACKUP_S3_ENDPOINT must be an https address without a path, like https://s3.<region>.backblazeb2.com, or the backup does not start",
        );
      }
      // The worker's rule for the bucket (apps/worker/src/backup/settings.ts); keep the two in step.
      if (!/^[A-Za-z0-9][A-Za-z0-9-]{4,61}[A-Za-z0-9]$/.test(value("BACKUP_S3_BUCKET"))) {
        throw new Error(
          "BACKUP_S3_BUCKET must be the bucket's name: 6 to 63 letters, digits and hyphens, not starting or ending with a hyphen, or the backup does not start",
        );
      }
      if (!isAgeRecipient(value("BACKUP_AGE_RECIPIENT"))) {
        throw new Error(
          "BACKUP_AGE_RECIPIENT must be the age1... line of an X25519 key made with age-keygen -pq=false (62 characters; a post-quantum age1pq1... key is refused), or the backup does not start",
        );
      }
    }
    config.databasePassword = value("DATABASE_PASSWORD");
    config.login = {
      authSecret: value("AUTH_SECRET"),
      smtpUser: value("SMTP_USER"),
      smtpPassword: value("SMTP_PASSWORD"),
    };
    config.monitoring = {
      sentryDsn: value("SENTRY_DSN"),
      sentryBrowserDsn: value("SENTRY_BROWSER_DSN"),
    };
    if (wantBackup) {
      config.backup = {
        endpoint: value("BACKUP_S3_ENDPOINT"),
        region: value("BACKUP_S3_REGION"),
        bucket: value("BACKUP_S3_BUCKET"),
        accessKeyId: value("BACKUP_S3_ACCESS_KEY_ID"),
        secretAccessKey: value("BACKUP_S3_SECRET_ACCESS_KEY"),
        ageRecipient: value("BACKUP_AGE_RECIPIENT"),
      };
    }
  }
  if (wantSsh) {
    config.ssh = {
      host: sshHost(account),
      user: sshUser(account),
      identity: keyFile === "" ? { agent: agentSocket } : { keyFile },
      knownHostsFile: value("SSH_KNOWN_HOSTS_FILE"),
    };
  }
  return config;
}
