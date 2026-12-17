import {
  createTransport,
  parseEnvelope,
  type Envelope,
  type Event,
  type SerializedMetric,
  type SerializedMetricContainer,
} from "@sentry/core";
import { itemsOfType } from "./fake-sentry";
import type { TransportFactory } from "./server";

export {
  startFakeSentry,
  startIpv6OnlyFakeSentry,
  type FakeSentry,
  type FakeSentryOptions,
} from "./fake-sentry";

/** A transport that keeps every envelope in memory instead of sending it. */
export function createTestTransport(): {
  transport: TransportFactory;
  envelopes(): Envelope[];
  events(): Event[];
  transactions(): Event[];
  metrics(): SerializedMetric[];
} {
  const envelopes: Envelope[] = [];
  const transport: TransportFactory = (options) =>
    createTransport(options, async (request) => {
      envelopes.push(parseEnvelope(request.body));
      return { statusCode: 200 };
    });
  return {
    transport,
    envelopes: () => [...envelopes],
    events: () => itemsOfType(envelopes, "event"),
    transactions: () => itemsOfType(envelopes, "transaction"),
    metrics: () =>
      itemsOfType(envelopes, "trace_metric").flatMap(
        (payload) => (payload as unknown as SerializedMetricContainer).items,
      ),
  };
}
