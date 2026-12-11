import type { QueryExecution } from "@massivedatascope/loom-front/arrow";
import type { StatusBarProps } from "@massivedatascope/loom-front/ui";
import type { TranslationKey } from "../i18n";

/** The `StatusBar` tone for a settled query; states outside this map (idle, in flight) read as neutral. */
const TONES: Partial<Record<QueryExecution["kind"], StatusBarProps["tone"]>> = {
  completed: "success",
  failed: "danger",
  cancelled: "warning",
};

export function toneOf(execution: QueryExecution): NonNullable<StatusBarProps["tone"]> {
  return TONES[execution.kind] ?? "neutral";
}

/** The catalog label of each state, for the status bar's "State" line. */
export const STATE_LABELS: Record<QueryExecution["kind"], TranslationKey> = {
  idle: "data.states.idle",
  starting: "data.states.starting",
  streaming: "data.states.streaming",
  cancelling: "data.states.cancelling",
  completed: "data.states.completed",
  failed: "data.states.failed",
  cancelled: "data.states.cancelled",
};

/** Whether a query is in flight: a run is waiting to start, streaming, or being cancelled. */
export function isBusy(execution: QueryExecution): boolean {
  return execution.kind === "starting" || execution.kind === "streaming" || execution.kind === "cancelling";
}
