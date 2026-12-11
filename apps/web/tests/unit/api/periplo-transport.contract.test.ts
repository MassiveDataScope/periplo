import { Table, tableToIPC } from "apache-arrow";
import { LoomClient } from "@massivedatascope/loom-front/http";
import type { TransportScenario } from "@massivedatascope/loom-front/testing";
import { describeArrowQueryTransportContract } from "@massivedatascope/loom-front/testing/vitest";
import { PeriploQueryTransport } from "../../../src/api/periplo-transport";
import type { paths } from "../../../src/api/schema";

const QUERY_ID = "0b9f6a3e-4a53-4c1e-9d0b-0d3f6f1c2a11";
const QUERIES_PATH = "/api/v1/queries";
/** An Arrow IPC stream ends with a continuation marker and a zero length: without it, the stream reads as cut. */
const END_OF_STREAM_BYTES = 8;

/**
 * periplo's query routes answering one scenario, with fetch's own behaviour on abort. Like the battery asks, it
 * serves only the scenario's request and query id: another SQL, row limit or id gets loom's error answer.
 */
class FakePeriploServer {
  constructor(private readonly scenario: TransportScenario) {}

  readonly fetch = async (input: RequestInfo | URL): Promise<Response> => {
    const request = input as Request;
    if (request.signal.aborted) throw new DOMException("The operation was aborted.", "AbortError");
    const path = new URL(request.url).pathname;
    if (request.method === "POST" && path === QUERIES_PATH) {
      return (await this.isExpected(request)) ? this.arrowAnswer(request.signal) : this.refusal(400, "bad_request");
    }
    if (path !== `${QUERIES_PATH}/${this.queryId}`) return this.refusal(404, "not_found");
    if (request.method === "GET") return this.statusAnswer();
    if (request.method === "DELETE") return new Response(null, { status: 202 });
    throw new Error(`unexpected request ${request.method} ${path}`);
  };

  private get queryId(): string {
    return this.scenario.queryId ?? QUERY_ID;
  }

  /** Whether the POST body asks for the scenario's SQL and row limit, as periplo's API names them. */
  private async isExpected(request: Request): Promise<boolean> {
    const expected = this.scenario.request;
    if (!expected) return true;
    const body = (await request.json()) as { sql?: unknown; max_rows?: unknown };
    return body.sql === expected.sql && body.max_rows === expected.maxRows;
  }

  private refusal(status: number, code: string): Response {
    return Response.json({ detail: { code, message: `the fake server does not serve this ${code}` } }, { status });
  }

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
    return new Response(body, { headers: { "content-type": "application/vnd.apache.arrow.stream", "x-query-id": this.queryId } });
  }

  private statusAnswer(): Response {
    const { state, rows, isTruncated, error } = this.scenario.status;
    return Response.json({ id: this.queryId, state, rows, bytes: 0, truncated: isTruncated, snapshots: {}, error: error ?? null });
  }
}

describeArrowQueryTransportContract("PeriploQueryTransport", (scenario) => {
  const server = new FakePeriploServer(scenario);
  return new PeriploQueryTransport(new LoomClient<paths>({ baseUrl: "http://periplo.test/api/v1", fetch: server.fetch }));
});
