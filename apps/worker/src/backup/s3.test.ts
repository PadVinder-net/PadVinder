import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startFakeS3 } from "./fake-s3";
import { putObject, S3Error, type S3Target } from "./s3";

const KEY = "staging/20270312T020000Z-manual.dump.age";
const bytes = Buffer.from("not really encrypted, but bytes all the same");
const file = (path: string) => ({
  path,
  size: bytes.length,
  sha256Hex: createHash("sha256").update(bytes).digest("hex"),
  md5Base64: createHash("md5").update(bytes).digest("base64"),
});

let dir: string;
let path: string;
let fake: Awaited<ReturnType<typeof startFakeS3>>;
const target = (endpoint: string): S3Target => ({
  endpoint,
  region: "eu-test-001",
  bucket: "backup-bucket-test",
  accessKeyId: "test-key-id",
  secretAccessKey: "test-secret",
});

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "s3-test-"));
  path = join(dir, "dump.age");
  await writeFile(path, bytes);
  fake = await startFakeS3();
});

afterEach(async () => {
  await fake.close();
  await rm(dir, { recursive: true, force: true });
});

describe("putObject", () => {
  it("sends one signed PUT with the hashes", async () => {
    await putObject(target(`${fake.endpoint}/`), KEY, file(path));

    const stored = fake.objects().get(`backup-bucket-test/${KEY}`);
    expect(stored?.body.equals(bytes)).toBe(true);
    const headers = stored?.headers ?? {};
    const { sha256Hex, md5Base64, size } = file(path);
    expect(headers["x-amz-content-sha256"]).toBe(sha256Hex);
    expect(headers["content-md5"]).toBe(md5Base64);
    expect(headers["content-length"]).toBe(String(size));
    expect(headers["authorization"]).toMatch(/^AWS4-HMAC-SHA256 Credential=test-key-id\//);
    expect(headers["authorization"]).toContain("/eu-test-001/s3/aws4_request");
    expect(fake.requests()).toHaveLength(1);
  });

  it("throws S3Error with the status and B2's code, without bucket or key ID", async () => {
    fake.setStatus(403, "AccessDenied");
    const error = await putObject(target(fake.endpoint), KEY, file(path)).catch((e) => e);

    expect(error).toBeInstanceOf(S3Error);
    expect(error.status).toBe(403);
    expect(error.code).toBe("AccessDenied");
    expect(error.message).not.toContain("backup-bucket-test");
    expect(error.message).not.toContain("test-key-id");
  });

  it("throws S3Error with status null when no answer comes", async () => {
    const error = await putObject(target("https://127.0.0.1:1"), KEY, file(path), {
      timeoutMs: 1000,
    }).catch((e) => e);

    expect(error).toBeInstanceOf(S3Error);
    expect(error.status).toBeNull();
    expect(error.message).toBe("S3 PUT failed: no answer ");
  });
});
