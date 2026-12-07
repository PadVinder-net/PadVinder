import { createReadStream, createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { AwsV4Signer } from "aws4fetch";

export type S3Target = {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
};

// The message names the method only: never the bucket, the endpoint or the key. No parameter
// properties: `scripts/backup-restore-test.ts` loads this file with Node's type stripping.
export class S3Error extends Error {
  readonly status: number | null;
  readonly code: string | null;
  constructor(status: number | null, code: string | null, method: "PUT" | "GET" | "LIST" = "PUT") {
    super(`S3 ${method} failed: ${status ?? "no answer"} ${code ?? ""}`);
    this.status = status;
    this.code = code;
    this.name = "S3Error";
  }
}

async function errorCodeOf(response: Response): Promise<string | null> {
  try {
    const reader = response.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (length < 4096) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      length += value.length;
    }
    await reader.cancel().catch(() => undefined);
    const text = Buffer.concat(chunks).subarray(0, 4096).toString("utf8");
    return /<Code>([A-Za-z0-9_.-]{1,64})<\/Code>/.exec(text)?.[1] ?? null;
  } catch {
    return null;
  }
}

function objectUrl(target: S3Target, key: string): string {
  const encodedKey = key.split("/").map(encodeURIComponent).join("/");
  return `${bucketUrl(target)}/${encodedKey}`;
}

function bucketUrl(target: S3Target): string {
  return `${target.endpoint.replace(/\/$/, "")}/${encodeURIComponent(target.bucket)}`;
}

type RequestOptions = { fetch?: typeof fetch; timeoutMs?: number; signal?: AbortSignal };

function requestSignal(options: RequestOptions): AbortSignal {
  return AbortSignal.any([
    AbortSignal.timeout(options.timeoutMs ?? 300_000),
    ...(options.signal ? [options.signal] : []),
  ]);
}

async function signedGet(
  target: S3Target,
  url: string,
  method: "GET" | "LIST",
  options: RequestOptions,
): Promise<Response> {
  const signed = await new AwsV4Signer({
    method: "GET",
    url,
    accessKeyId: target.accessKeyId,
    secretAccessKey: target.secretAccessKey,
    region: target.region,
    service: "s3",
  }).sign();
  let response: Response;
  try {
    response = await (options.fetch ?? fetch)(signed.url, {
      method: "GET",
      headers: signed.headers,
      signal: requestSignal(options),
    });
  } catch {
    throw new S3Error(null, null, method);
  }
  if (!response.ok) throw new S3Error(response.status, await errorCodeOf(response), method);
  return response;
}

const XML_ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
};

function xmlText(value: string): string {
  return value.replace(/&(amp|lt|gt|quot|apos);/g, (entity) => XML_ENTITIES[entity] ?? entity);
}

/** Every object under `prefix`, with ListObjectsV2, page after page. */
export async function listObjects(
  target: S3Target,
  prefix: string,
  options: RequestOptions = {},
): Promise<Array<{ key: string; size: number }>> {
  const objects: Array<{ key: string; size: number }> = [];
  let continuationToken: string | undefined;
  do {
    const query = new URLSearchParams({ "list-type": "2", prefix });
    if (continuationToken !== undefined) query.set("continuation-token", continuationToken);
    const response = await signedGet(target, `${bucketUrl(target)}?${query}`, "LIST", options);
    let text: string;
    try {
      text = await response.text();
    } catch {
      throw new S3Error(response.status, null, "LIST");
    }
    for (const [, contents] of text.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const key = /<Key>([\s\S]*?)<\/Key>/.exec(contents!)?.[1];
      const size = /<Size>(\d+)<\/Size>/.exec(contents!)?.[1];
      if (key === undefined || size === undefined) throw new S3Error(response.status, null, "LIST");
      objects.push({ key: xmlText(key), size: Number(size) });
    }
    const truncated = /<IsTruncated>true<\/IsTruncated>/.test(text);
    const next = /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(text)?.[1];
    if (truncated && next === undefined) throw new S3Error(response.status, null, "LIST");
    const nextToken = truncated ? xmlText(next!) : undefined;
    // A page that hands back the token it was sent would list forever.
    if (nextToken !== undefined && nextToken === continuationToken) {
      throw new S3Error(response.status, null, "LIST");
    }
    continuationToken = nextToken;
  } while (continuationToken !== undefined);
  return objects;
}

/** Streams one object to `toFile`, created with mode 600. */
export async function getObject(
  target: S3Target,
  key: string,
  toFile: string,
  options: RequestOptions = {},
): Promise<void> {
  const response = await signedGet(target, objectUrl(target, key), "GET", options);
  if (!response.body) throw new S3Error(response.status, null, "GET");
  try {
    await pipeline(
      Readable.fromWeb(response.body as import("node:stream/web").ReadableStream<Uint8Array>),
      createWriteStream(toFile, { mode: 0o600 }),
    );
  } catch {
    throw new S3Error(response.status, null, "GET");
  }
}

export async function putObject(
  target: S3Target,
  key: string,
  file: { path: string; size: number; sha256Hex: string; md5Base64: string },
  options: RequestOptions = {},
): Promise<void> {
  const url = objectUrl(target, key);
  const signed = await new AwsV4Signer({
    method: "PUT",
    url,
    accessKeyId: target.accessKeyId,
    secretAccessKey: target.secretAccessKey,
    region: target.region,
    service: "s3",
    headers: {
      "X-Amz-Content-Sha256": file.sha256Hex,
      "Content-MD5": file.md5Base64,
      "Content-Length": String(file.size),
    },
  }).sign();

  let response: Response;
  try {
    response = await (options.fetch ?? fetch)(signed.url, {
      method: "PUT",
      headers: signed.headers,
      body: Readable.toWeb(createReadStream(file.path)) as unknown as BodyInit,
      duplex: "half",
      signal: requestSignal(options),
    } as RequestInit);
  } catch {
    throw new S3Error(null, null);
  }
  if (!response.ok) throw new S3Error(response.status, await errorCodeOf(response));
  await response.body?.cancel().catch(() => undefined);
}
