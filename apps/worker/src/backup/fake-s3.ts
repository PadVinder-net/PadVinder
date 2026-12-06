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

export async function startFakeS3(options: { status?: number; errorCode?: string } = {}) {
  const objects = new Map<string, StoredObject>();
  const requests: RecordedRequest[] = [];
  let status = options.status ?? 200;
  let errorCode = options.errorCode;

  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const path = decodeURIComponent((request.url ?? "/").split("?")[0] ?? "/");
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
