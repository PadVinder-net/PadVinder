import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { AwsV4Signer } from "aws4fetch";

export type S3Target = {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
};

export class S3Error extends Error {
  constructor(
    readonly status: number | null,
    readonly code: string | null,
  ) {
    super(`S3 PUT failed: ${status ?? "no answer"} ${code ?? ""}`);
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

export async function putObject(
  target: S3Target,
  key: string,
  file: { path: string; size: number; sha256Hex: string; md5Base64: string },
  options: { fetch?: typeof fetch; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<void> {
  const encodedKey = key.split("/").map(encodeURIComponent).join("/");
  const url = `${target.endpoint.replace(/\/$/, "")}/${encodeURIComponent(target.bucket)}/${encodedKey}`;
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
      signal: AbortSignal.any([
        AbortSignal.timeout(options.timeoutMs ?? 300_000),
        ...(options.signal ? [options.signal] : []),
      ]),
    } as RequestInit);
  } catch {
    throw new S3Error(null, null);
  }
  if (!response.ok) throw new S3Error(response.status, await errorCodeOf(response));
  await response.body?.cancel().catch(() => undefined);
}
