import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

type StoredObject = { body: Buffer; headers: Record<string, string> };
type RecordedRequest = { method: string; path: string; headers: Record<string, string> };

function flatten(headers: Record<string, string | string[] | undefined>): Record<string, string> {
  const flat: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value !== undefined) flat[name] = Array.isArray(value) ? value.join(", ") : value;
  }
  return flat;
}

function xmlEscape(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** ListObjectsV2 over the stored objects of one bucket; the token is the last key of a page. */
function listXml(
  objects: Map<string, StoredObject>,
  bucket: string,
  query: URLSearchParams,
  maxKeys: number,
): string {
  const prefix = query.get("prefix") ?? "";
  const after = query.get("continuation-token");
  const keys = [...objects.keys()]
    .filter((path) => path.startsWith(`${bucket}/`))
    .map((path) => path.slice(bucket.length + 1))
    .filter((key) => key.startsWith(prefix) && (after === null || key > after))
    .sort();
  const page = keys.slice(0, maxKeys);
  const truncated = keys.length > page.length;
  const contents = page
    .map(
      (key) =>
        `<Contents><Key>${xmlEscape(key)}</Key><Size>${objects.get(`${bucket}/${key}`)!.body.length}</Size></Contents>`,
    )
    .join("");
  const next = truncated
    ? `<NextContinuationToken>${xmlEscape(page.at(-1)!)}</NextContinuationToken>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><Name>${xmlEscape(bucket)}</Name><KeyCount>${page.length}</KeyCount><IsTruncated>${truncated}</IsTruncated>${contents}${next}</ListBucketResult>`;
}

export async function startFakeS3(
  options: { status?: number; errorCode?: string; maxKeys?: number } = {},
) {
  const objects = new Map<string, StoredObject>();
  const requests: RecordedRequest[] = [];
  let status = options.status ?? 200;
  let errorCode = options.errorCode;

  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const [rawPath, rawQuery] = (request.url ?? "/").split("?");
      const path = decodeURIComponent(rawPath ?? "/");
      const query = new URLSearchParams(rawQuery ?? "");
      const headers = flatten(request.headers);
      requests.push({ method: request.method ?? "", path, headers });
      if (status >= 400) {
        response.writeHead(status, { "content-type": "application/xml" });
        response.end(
          `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${errorCode ?? "InternalError"}</Code><Message>bucket backup-bucket-test refused the request</Message></Error>`,
        );
        return;
      }
      if (request.method === "PUT") {
        objects.set(path.replace(/^\//, ""), { body: Buffer.concat(chunks), headers });
      }
      if (request.method === "GET") {
        const stored = path.replace(/^\//, "");
        if (!stored.includes("/") && query.get("list-type") === "2") {
          response.writeHead(200, { "content-type": "application/xml" });
          response.end(listXml(objects, stored, query, options.maxKeys ?? 1000));
          return;
        }
        const object = objects.get(stored);
        if (!object) {
          response.writeHead(404, { "content-type": "application/xml" });
          response.end(
            `<?xml version="1.0" encoding="UTF-8"?><Error><Code>NoSuchKey</Code></Error>`,
          );
          return;
        }
        response.writeHead(200, { "content-length": String(object.body.length) });
        response.end(object.body);
        return;
      }
      response.writeHead(status);
      response.end();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  return {
    endpoint: `http://127.0.0.1:${port}`,
    objects: () => objects,
    requests: () => requests,
    setStatus(next: number, nextErrorCode?: string) {
      status = next;
      errorCode = nextErrorCode;
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
