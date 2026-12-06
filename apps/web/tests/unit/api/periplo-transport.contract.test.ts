import { Table, tableToIPC } from "apache-arrow";
import { LoomClient } from "@massivedatascope/loom-front/http";
import { describeArrowQueryTransportContract, type TransportScenario } from "@massivedatascope/loom-front/testing";
import { PeriploQueryTransport } from "../../../src/api/periplo-transport";
import type { paths } from "../../../src/api/schema";

const QUERY_ID = "0b9f6a3e-4a53-4c1e-9d0b-0d3f6f1c2a11";
/** An Arrow IPC stream ends with a continuation marker and a zero length: without it, the stream reads as cut. */
const END_OF_STREAM_BYTES = 8;

/** periplo's query routes answering one scenario, with fetch's own behaviour on abort. */
class FakePeriploServer {
  constructor(private readonly scenario: TransportScenario) {}

  readonly fetch = async (input: RequestInfo | URL): Promise<Response> => {
    const request = input as Request;
    if (request.signal.aborted) throw new DOMException("The operation was aborted.", "AbortError");
    const route = `${request.method} ${new URL(request.url).pathname}`;
    if (route === "POST /api/v1/queries") return this.arrowAnswer(request.signal);
    if (route === `GET /api/v1/queries/${QUERY_ID}`) return this.statusAnswer();
    if (route === `DELETE /api/v1/queries/${QUERY_ID}`) return new Response(null, { status: 202 });
    throw new Error(`unexpected request ${route}`);
  };

  /** The scenario's batches as an Arrow stream, cut short and broken after `failAfter` batches when it says so. */
  private arrowAnswer(signal: AbortSignal): Response {
    const { schema, batches, failAfter } = this.scenario;
    const sent = new Table(schema, batches.slice(0, failAfter ?? batches.length));
    const whole = tableToIPC(sent, "stream");
    const bytes = failAfter === undefined ? whole : whole.subarray(0, whole.byteLength - END_OF_STREAM_BYTES);
    // Pulled chunk by chunk, so a failure lands after the bytes already read and not over them.
    const chunks = [bytes];
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        signal.addEventListener("abort", () => controller.error(new DOMException("The operation was aborted.", "AbortError")));
      },
      pull(controller) {
        const chunk = chunks.shift();
        if (chunk !== undefined) controller.enqueue(chunk);
        else if (failAfter === undefined) controller.close();
        else controller.error(new TypeError("network error"));
      },
    });
    return new Response(body, { headers: { "content-type": "application/vnd.apache.arrow.stream", "x-query-id": QUERY_ID } });
  }

  private statusAnswer(): Response {
    const { state, rows, isTruncated, error } = this.scenario.status;
    return Response.json({ id: QUERY_ID, state, rows, bytes: 0, truncated: isTruncated, snapshots: {}, error: error ?? null });
  }
}

describeArrowQueryTransportContract("PeriploQueryTransport", (scenario) => {
  const server = new FakePeriploServer(scenario);
  return new PeriploQueryTransport(new LoomClient<paths>({ baseUrl: "http://periplo.test/api/v1", fetch: server.fetch }));
});
