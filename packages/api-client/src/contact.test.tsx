import { contactFixture } from "@padvinder/contracts/fixtures";
import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { client } from "./generated/client.gen";
import { useContact } from "./index";
import { createTestQueryClient } from "./testing";

beforeEach(() => client.setConfig({ baseUrl: "http://localhost" }));
afterEach(() => client.setConfig({ baseUrl: "", fetch: globalThis.fetch }));

test("useContact reads /api/contact and reads it again on a second mount", async () => {
  const urls: string[] = [];
  client.setConfig({
    fetch: async (input: Request | string | URL, init?: RequestInit) => {
      urls.push(new URL(new Request(input, init).url).pathname);
      return Response.json(contactFixture);
    },
  });
  const queryClient = createTestQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const first = renderHook(() => useContact(), { wrapper });
  await waitFor(() => expect(first.result.current.data).toEqual(contactFixture));
  first.unmount();
  renderHook(() => useContact(), { wrapper });
  await waitFor(() => expect(urls).toEqual(["/api/contact", "/api/contact"]));
});
