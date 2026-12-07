import { expect, test } from "vitest";
import { isAgeRecipient, isHttpsDsn, loadInfraConfig, senderDiffersFromMailbox } from "./config.ts";

const complete = {
  ALWAYSDATA_ACCOUNT: "acme",
  ALWAYSDATA_API_KEY: "api-key-value",
  DATABASE_PASSWORD: "database-password-value",
  AUTH_SECRET: "auth-secret-value-auth-secret-value-0000",
  SMTP_USER: "noreply@padvinder.net",
  SMTP_PASSWORD: "smtp-password-value",
  SENTRY_DSN: "https://0123456789abcdef@o123456.ingest.de.sentry.io/7654321",
  SENTRY_BROWSER_DSN: "https://fedcba9876543210@o123456.ingest.de.sentry.io/1234567",
  BACKUP_S3_ENDPOINT: "https://s3.example.test",
  BACKUP_S3_REGION: "eu-test-001",
  BACKUP_S3_BUCKET: "backup-bucket-test",
  BACKUP_S3_ACCESS_KEY_ID: "keyid0123456789",
  BACKUP_S3_SECRET_ACCESS_KEY: "secretaccesskey0123456789",
  BACKUP_AGE_RECIPIENT: "age1qpzry9x8gf2tvdw0s3jn54khce6mua7lqpzry9x8gf2tvdw0s3jn54khce",
  DEPLOY_SSH_AGENT_SOCK: "/tmp/ssh-agent.sock",
  SSH_KNOWN_HOSTS_FILE: "/tmp/known_hosts",
};

test("loadInfraConfig reads every variable and derives the SSH host and user", () => {
  expect(loadInfraConfig(complete, "staging")).toEqual({
    environment: "staging",
    account: "acme",
    apiKey: "api-key-value",
    databasePassword: "database-password-value",
    login: {
      authSecret: "auth-secret-value-auth-secret-value-0000",
      smtpUser: "noreply@padvinder.net",
      smtpPassword: "smtp-password-value",
    },
    monitoring: {
      sentryDsn: "https://0123456789abcdef@o123456.ingest.de.sentry.io/7654321",
      sentryBrowserDsn: "https://fedcba9876543210@o123456.ingest.de.sentry.io/1234567",
    },
    ssh: {
      host: "ssh-acme.alwaysdata.net",
      user: "acme",
      identity: { agent: "/tmp/ssh-agent.sock" },
      knownHostsFile: "/tmp/known_hosts",
    },
  });
});

test("loadInfraConfig reads the six backup settings in production only", () => {
  expect(loadInfraConfig(complete, "production").backup).toEqual({
    endpoint: "https://s3.example.test",
    region: "eu-test-001",
    bucket: "backup-bucket-test",
    accessKeyId: "keyid0123456789",
    secretAccessKey: "secretaccesskey0123456789",
    ageRecipient: complete.BACKUP_AGE_RECIPIENT,
  });
  // Staging is not backed up: the settings are not needed, and not read when set.
  const withoutBackup = Object.fromEntries(
    Object.entries(complete).filter(([name]) => !name.startsWith("BACKUP_")),
  );
  expect(loadInfraConfig(withoutBackup, "staging").backup).toBeUndefined();
  expect(loadInfraConfig({ ...complete, BACKUP_AGE_RECIPIENT: "bad" }, "staging").backup).toBe(
    undefined,
  );
  expect(() => loadInfraConfig(withoutBackup, "production")).toThrow(
    "Set these environment variables: BACKUP_S3_ENDPOINT, BACKUP_S3_REGION, BACKUP_S3_BUCKET, BACKUP_S3_ACCESS_KEY_ID, BACKUP_S3_SECRET_ACCESS_KEY, BACKUP_AGE_RECIPIENT",
  );
});

test("loadInfraConfig names every missing variable without values", () => {
  const source = { ALWAYSDATA_API_KEY: "api-key-value", DATABASE_PASSWORD: "" };
  let message = "";
  try {
    loadInfraConfig(source, "production");
  } catch (error) {
    message = (error as Error).message;
  }
  for (const name of [
    "ALWAYSDATA_ACCOUNT",
    "DATABASE_PASSWORD",
    "AUTH_SECRET",
    "SMTP_USER",
    "SMTP_PASSWORD",
    "SENTRY_DSN",
    "SENTRY_BROWSER_DSN",
    "BACKUP_S3_ENDPOINT",
    "BACKUP_S3_REGION",
    "BACKUP_S3_BUCKET",
    "BACKUP_S3_ACCESS_KEY_ID",
    "BACKUP_S3_SECRET_ACCESS_KEY",
    "BACKUP_AGE_RECIPIENT",
    "DEPLOY_SSH_AGENT_SOCK or DEPLOY_SSH_KEY_FILE",
    "SSH_KNOWN_HOSTS_FILE",
  ]) {
    expect(message).toContain(name);
  }
  expect(message).not.toContain("ALWAYSDATA_API_KEY");
  expect(message).not.toContain("api-key-value");
});

test("loadInfraConfig takes the key from DEPLOY_SSH_KEY_FILE over the agent when both are set", () => {
  expect(
    loadInfraConfig({ ...complete, DEPLOY_SSH_KEY_FILE: "/tmp/deploy_key" }, "staging").ssh
      ?.identity,
  ).toEqual({ keyFile: "/tmp/deploy_key" });
  expect(
    loadInfraConfig(
      { ...complete, DEPLOY_SSH_AGENT_SOCK: "", DEPLOY_SSH_KEY_FILE: "/tmp/deploy_key" },
      "staging",
    ).ssh?.identity,
  ).toEqual({ keyFile: "/tmp/deploy_key" });
});

test("loadInfraConfig ignores SSH_AUTH_SOCK, so a personal agent is never used by accident", () => {
  const { DEPLOY_SSH_AGENT_SOCK: _, ...withoutAgent } = complete;
  expect(() =>
    loadInfraConfig({ ...withoutAgent, SSH_AUTH_SOCK: "/tmp/personal-agent.sock" }, "staging"),
  ).toThrow("Set these environment variables: DEPLOY_SSH_AGENT_SOCK or DEPLOY_SSH_KEY_FILE");
});

test("loadInfraConfig needs the known hosts file with an agent too", () => {
  const { SSH_KNOWN_HOSTS_FILE: _, ...withoutKnownHosts } = complete;
  expect(() => loadInfraConfig(withoutKnownHosts, "staging")).toThrow(
    "Set these environment variables: SSH_KNOWN_HOSTS_FILE",
  );
});

test("loadInfraConfig can skip the env file's secrets and the SSH files", () => {
  const config = loadInfraConfig(
    { ALWAYSDATA_ACCOUNT: "acme", ALWAYSDATA_API_KEY: "k" },
    "staging",
    { envFileSecrets: false, ssh: false },
  );
  expect(config).toEqual({ environment: "staging", account: "acme", apiKey: "k" });
});

test("loadInfraConfig rejects an account name that is not a plain lowercase name", () => {
  for (const account of ["Acme", "acme corp", "acme;rm", "-acme"]) {
    let message = "";
    try {
      loadInfraConfig({ ...complete, ALWAYSDATA_ACCOUNT: account }, "staging");
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/ALWAYSDATA_ACCOUNT/);
    expect(message).not.toContain(account);
  }
});

test("loadInfraConfig names a missing env file secret alone, so the message says what to set", () => {
  for (const name of [
    "AUTH_SECRET",
    "SMTP_USER",
    "SMTP_PASSWORD",
    "SENTRY_DSN",
    "SENTRY_BROWSER_DSN",
    "BACKUP_S3_ENDPOINT",
    "BACKUP_S3_REGION",
    "BACKUP_S3_BUCKET",
    "BACKUP_S3_ACCESS_KEY_ID",
    "BACKUP_S3_SECRET_ACCESS_KEY",
    "BACKUP_AGE_RECIPIENT",
  ]) {
    expect(() => loadInfraConfig({ ...complete, [name]: undefined }, "production")).toThrow(
      `Set these environment variables: ${name}`,
    );
  }
});

test("loadInfraConfig refuses an AUTH_SECRET shorter than the API accepts, without its value", () => {
  const short = "0123456789abcdef0123456789abcde";
  let message = "";
  try {
    loadInfraConfig({ ...complete, AUTH_SECRET: short }, "staging");
  } catch (error) {
    message = (error as Error).message;
  }
  expect(message).toMatch(/AUTH_SECRET.*at least 32 characters/);
  expect(message).toContain("openssl rand -hex 32");
  expect(message).not.toContain(short);
});

test("loadInfraConfig refuses secrets the env file cannot carry, naming the variable only", () => {
  // Node's --env-file ends a value at #, strips quotes and trims spaces.
  const unsafe = [
    "has space",
    "has#hash",
    'has"quote',
    "has'quote",
    "has`tick",
    "has\\slash",
    "a\nb",
    "tést",
  ];
  for (const name of [
    "AUTH_SECRET",
    "SMTP_USER",
    "SMTP_PASSWORD",
    "SENTRY_DSN",
    "SENTRY_BROWSER_DSN",
    "BACKUP_S3_ENDPOINT",
    "BACKUP_S3_REGION",
    "BACKUP_S3_BUCKET",
    "BACKUP_S3_ACCESS_KEY_ID",
    "BACKUP_S3_SECRET_ACCESS_KEY",
    "BACKUP_AGE_RECIPIENT",
  ]) {
    for (const bad of unsafe) {
      const value = bad.padEnd(40, "x");
      let message = "";
      try {
        loadInfraConfig({ ...complete, [name]: value }, "production");
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toMatch(new RegExp(`^${name} `));
      expect(message).not.toContain(value);
    }
  }
});

test("loadInfraConfig refuses a SENTRY_DSN that is not an https DSN, without its value", () => {
  // The API and the worker refuse to start on a DSN that is not a URL.
  for (const bad of [
    "not-a-url",
    "ftp://key@o1.ingest.de.sentry.io/2",
    "key@o1.ingest/2",
    "http://key@o1.ingest.de.sentry.io/2",
    // URLs, but not DSNs: no public key, no project ID, a project ID that is no number.
    "https://example.com",
    "https://o1.ingest.de.sentry.io/2",
    "https://key@o1.ingest.de.sentry.io",
    "https://key@o1.ingest.de.sentry.io/project",
    "https://key@o1.ingest.de.sentry.io/2?x=1",
  ]) {
    let message = "";
    try {
      loadInfraConfig({ ...complete, SENTRY_DSN: bad }, "staging");
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/^SENTRY_DSN must be/);
    expect(message).not.toContain(bad);
  }
});

test("loadInfraConfig refuses a SENTRY_BROWSER_DSN that is not an https DSN, without its value", () => {
  for (const bad of ["not-a-url", "http://key@o1.ingest.de.sentry.io/2", "https://example.com"]) {
    let message = "";
    try {
      loadInfraConfig({ ...complete, SENTRY_BROWSER_DSN: bad }, "staging");
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/^SENTRY_BROWSER_DSN must be/);
    expect(message).not.toContain(bad);
  }
});

test("loadInfraConfig refuses an SMTP_USER other than the sender's mailbox, without values", () => {
  const other = "someone-else@padvinder.net";
  let message = "";
  try {
    loadInfraConfig({ ...complete, SMTP_USER: other }, "staging");
  } catch (error) {
    message = (error as Error).message;
  }
  expect(message).toMatch(/^SMTP_USER must be the mailbox address in mailFrom/);
  expect(message).not.toContain(other);
  expect(message).not.toContain("noreply@padvinder.net");
  // The same address in other letter case is the same mailbox.
  expect(() =>
    loadInfraConfig({ ...complete, SMTP_USER: "NoReply@PadVinder.net" }, "staging"),
  ).not.toThrow();
});

test("senderDiffersFromMailbox checks only Alwaysdata's SMTP server", () => {
  expect(senderDiffersFromMailbox("smtp-acme.alwaysdata.net", "other@padvinder.net")).toBe(true);
  expect(senderDiffersFromMailbox("smtp-acme.alwaysdata.net", "noreply@padvinder.net")).toBe(false);
  // Another mail service's login need not be an address.
  expect(senderDiffersFromMailbox("smtp.mail-service.example", "api-login-id")).toBe(false);
});

test("isHttpsDsn: the rule of parseDsn in packages/monitoring, https only", () => {
  for (const good of [
    "https://0123456789abcdef@o123456.ingest.de.sentry.io/7654321",
    "https://key@sentry.example.org:8443/sub/42",
  ]) {
    expect(isHttpsDsn(good)).toBe(true);
  }
  for (const bad of [
    "https://example.com",
    "https://example.com/1",
    "https://:key@example.com/1",
    "https://key-with-dash@example.com/1",
    "https://key@example.com",
    "https://key@example.com/",
    "https://key@example.com/1/",
    "https://key@example.com/abc",
    "https://key@example.com/1?x=1",
    "https://key@example.com/1#x",
    "http://key@example.com/1",
  ]) {
    expect(isHttpsDsn(bad)).toBe(false);
  }
});

test("loadInfraConfig refuses a BACKUP_AGE_RECIPIENT that is not an X25519 age recipient, without its value", () => {
  for (const bad of [
    "age1pq1" + "q".repeat(80),
    "ssh-ed25519AAAA",
    "age1short",
    "AGE1" + "q".repeat(58),
  ]) {
    let message = "";
    try {
      loadInfraConfig({ ...complete, BACKUP_AGE_RECIPIENT: bad }, "production");
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/^BACKUP_AGE_RECIPIENT must be/);
    expect(message).toContain("age-keygen -pq=false");
    expect(message).not.toContain(bad);
  }
});

test("loadInfraConfig refuses a BACKUP_S3_ENDPOINT that is not an https origin, without its value", () => {
  for (const bad of [
    "http://s3.example.test",
    "https://s3.example.test/bucket",
    "s3.example.test",
    "https://s3.example.test/?a=b",
  ]) {
    let message = "";
    try {
      loadInfraConfig({ ...complete, BACKUP_S3_ENDPOINT: bad }, "production");
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/^BACKUP_S3_ENDPOINT must be/);
    expect(message).not.toContain(bad);
  }
});

test("loadInfraConfig accepts a bucket name with upper case and refuses one the worker refuses, without its value", () => {
  expect(
    loadInfraConfig({ ...complete, BACKUP_S3_BUCKET: "Backup-Bucket-Test" }, "production").backup
      ?.bucket,
  ).toBe("Backup-Bucket-Test");
  for (const bad of ["short", "bucket_name", "bucket.name", "-bucket-name", "bucket-name-"]) {
    let message = "";
    try {
      loadInfraConfig({ ...complete, BACKUP_S3_BUCKET: bad }, "production");
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/^BACKUP_S3_BUCKET must be/);
    expect(message).not.toContain(bad);
  }
});

test("isAgeRecipient: the rule of the worker's isAgeRecipient, X25519 only", () => {
  expect(isAgeRecipient(complete.BACKUP_AGE_RECIPIENT)).toBe(true);
  expect(isAgeRecipient("age1pq1" + "q".repeat(80))).toBe(false);
  expect(isAgeRecipient(complete.BACKUP_AGE_RECIPIENT + "q")).toBe(false);
  expect(isAgeRecipient("age1" + "b".repeat(58))).toBe(false);
});
