import { ApiError } from "@massivedatascope/loom-front/core";
import {
  ArrowStreamReader,
  type ArrowQueryTransport,
  type QueryStartOptions,
  type QueryStatus,
  type StartedQuery,
  type TransportCallOptions,
} from "@massivedatascope/loom-front/arrow";
import type { LoomClient } from "@massivedatascope/loom-front/http";
import type { paths } from "./schema";

export type PeriploClient = LoomClient<paths>;

/** The server's queue is `max_concurrent` wide; beyond it a start answers 429 rather than waiting unbounded. */
const MAX_START_RETRIES = 3;

/** loom-front's status plus what periplo's server also reports: the result's size and the table versions it read. */
export interface PeriploQueryStatus extends QueryStatus {
  readonly bytes: number;
  readonly snapshots: Readonly<Record<string, number>>;
}

/** Periplo routes and Arrow decoding behind loom-front's `ArrowQueryTransport` port. */
export class PeriploQueryTransport implements ArrowQueryTransport<PeriploQueryStatus> {
  constructor(private readonly client: PeriploClient) {}

  async start(sql: string, { maxRows, signal }: QueryStartOptions): Promise<StartedQuery> {
    const { response } = await this.postQuery(sql, maxRows, signal);
    const queryId = response.headers.get("x-query-id");
    try {
      const stream = await ArrowStreamReader.open(response, { signal });
      return { queryId, schema: stream.schema, batches: stream.batches };
    } catch (error) {
      // The server query exists even though its stream is unreadable: stop it rather than leak it.
      if (queryId) void this.cancel(queryId).catch(() => undefined);
      throw error;
    }
  }

  async status(queryId: string, { signal }: TransportCallOptions): Promise<PeriploQueryStatus> {
    const { data } = await this.client.api.GET("/queries/{id}", { params: { path: { id: queryId } }, signal });
    if (!data) throw new Error("The status response had no body");
    const { state, rows, bytes, truncated, snapshots, error } = data;
    return { state, rows, bytes, isTruncated: truncated, snapshots, error: error ?? null };
  }

  async cancel(queryId: string): Promise<void> {
    await this.client.api.DELETE("/queries/{id}", { params: { path: { id: queryId } } });
  }

  /**
   * The queue is full: a silent retry with the server's own `Retry-After`, waiting longer each
   * time, up to `MAX_START_RETRIES`. No new `QueryExecution` kind — the caller only ever sees
   * `starting` for a little longer, or the same errors it always could.
   */
  private async postQuery(sql: string, maxRows: number | undefined, signal: AbortSignal) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.client.api.POST("/queries", { body: { sql, max_rows: maxRows }, parseAs: "stream", signal });
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 429 || attempt >= MAX_START_RETRIES) throw error;
        await this.wait((error.retryAfterSeconds ?? 1) * (attempt + 1) * 1000, signal);
      }
    }
  }

  /** Waits `ms`, or rejects as soon as `signal` aborts — whichever comes first. */
  private wait(ms: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.reject(this.abortError());
    return new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        clearTimeout(timer);
        reject(this.abortError());
      };
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }

  private abortError(): Error {
    return Object.assign(new Error("Aborted while waiting to retry"), { name: "AbortError" });
  }
}
