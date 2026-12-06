import { ArrowQueryController, ResultBuffer } from "@massivedatascope/loom-front/arrow";
import { LoomClient } from "@massivedatascope/loom-front/http";
import type { QuerySession } from "@massivedatascope/loom-front/react";
import { PeriploQueryTransport, type PeriploClient, type PeriploQueryStatus } from "../api/periplo-transport";
import { createTableFactsStore, type TableFactsStore } from "../api/table-facts";
import type { paths } from "../api/schema";

export interface Dependencies {
  readonly client: PeriploClient;
  /** The lake's facts about tables (detail, stats, history), deduped and capped for the whole session. */
  readonly tableFacts: TableFactsStore;
  /** Builds a controller and the buffer it feeds; the caller disposes both, in that order. */
  createQuerySession(): QuerySession<ResultBuffer, PeriploQueryStatus>;
}

export function createDependencies(options: { baseUrl: string; fetch?: typeof globalThis.fetch }): Dependencies {
  const client = new LoomClient<paths>(options);
  const transport = new PeriploQueryTransport(client);
  const tableFacts = createTableFactsStore(client, { concurrency: 3, retain: 300 });
  return {
    client,
    tableFacts,
    createQuerySession() {
      const buffer = new ResultBuffer();
      const controller = new ArrowQueryController({ transport, sink: buffer });
      return {
        controller,
        resource: buffer,
        dispose() {
          controller.destroy();
          buffer.dispose();
        },
      };
    },
  };
}
