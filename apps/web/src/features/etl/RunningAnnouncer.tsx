import { useEffect, useMemo, useRef, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import type { NoticeInit, NoticeTone } from "@massivedatascope/loom-front/core";
import { useNotices } from "../../app/notices";
import type { TranslationKey } from "../../i18n";
import { formatDuration, statusOf, type RunState } from "./run-state";
import type { ExecutionStatus } from "./status-swatch";
import type { Etl, RunningRun } from "./useEtl";

interface RunningAnnouncerProps {
  readonly running: readonly RunningRun[];
  /** Where a run's real outcome shows up once it drops out of `running`, which carries no terminal state of its own. */
  readonly etls: readonly Etl[];
}

function runStates(etls: readonly Etl[]): ReadonlyMap<string, RunState> {
  const states = new Map<string, RunState>();
  for (const etl of etls) {
    if (etl.last_run) states.set(etl.last_run.id, etl.last_run.state);
    for (const run of etl.recent) states.set(run.id, run.state);
  }
  return states;
}

type Translate = TFunction;

interface RunEnd {
  readonly sentence: TranslationKey;
  readonly tone: NoticeTone;
}

/** The ways a run is known to have ended. */
type TerminalStatus = Extract<ExecutionStatus, "completed" | "failed" | "stopped">;

/** How the end of a run reads and how much it asks of the person, by its outcome. */
const RUN_ENDS = {
  completed: { sentence: "etl.dashboard.running.finished", tone: "success" },
  failed: { sentence: "etl.dashboard.running.failed", tone: "error" },
  stopped: { sentence: "etl.dashboard.running.stopped", tone: "warning" },
} as const satisfies Record<TerminalStatus, RunEnd>;
/** A run that left `running` before the dashboard's own list caught up with it: it ended, nobody knows how yet. */
const UNKNOWN_RUN_END: RunEnd = { sentence: "etl.dashboard.running.ended", tone: "info" };

/** The notice of a run that left `running`: its outcome as `statusOf` draws it, or a plain "finished" while the
 * dashboard's own list has not caught up with it (never a guessed "completed"). One notice per run. */
function finishNotice(run: RunningRun, state: RunState | undefined, finishedAt: number, t: Translate): NoticeInit {
  // Its last attempt's: a run retried from Prefect's UI keeps its first start.
  const started = run.attempt_started_at;
  const duration = formatDuration(started !== null ? (finishedAt - Date.parse(started)) / 1000 : null) ?? "—";
  const status = state === undefined ? null : statusOf(state, started);
  const end = status === "completed" || status === "failed" || status === "stopped" ? RUN_ENDS[status] : UNKNOWN_RUN_END;
  return { id: `etl-run:${run.id}`, tone: end.tone, title: t(end.sentence, { etl: run.etl, duration }) };
}

/**
 * Says when a run starts, in a polite live region, and raises a notice when one finishes (and how), never the clock
 * ticking: the runs on screen change silently otherwise. The runs already going when the page opens are not announced.
 * The end of a run is left to its notice, which is announced by the notice region: it is never said twice.
 */
export function RunningAnnouncer({ running, etls }: RunningAnnouncerProps) {
  const { t } = useTranslation();
  const notices = useNotices();
  const runStateById = useMemo(() => runStates(etls), [etls]);
  const [announcement, setAnnouncement] = useState("");
  const lastKnown = useRef<ReadonlyMap<string, RunningRun> | null>(null);

  useEffect(() => {
    const previous = lastKnown.current;
    lastKnown.current = new Map(running.map((run) => [run.id, run]));
    if (previous === null) return;
    const currentIds = new Set(running.map((run) => run.id));
    const finishedAt = Date.now();
    const finished = [...previous.values()].filter((run) => !currentIds.has(run.id));
    for (const run of finished) notices.notify(finishNotice(run, runStateById.get(run.id), finishedAt, t));
    const started = running.filter((run) => !previous.has(run.id)).map((run) => t("etl.dashboard.running.started", { etl: run.etl }));
    // Also when runs only ended: the region must not go on saying that a run which is over has started.
    if (finished.length + started.length > 0) setAnnouncement(started.join(" "));
  }, [running, runStateById, notices, t]);

  return (
    <p className="nt-sr-only" aria-live="polite">
      {announcement}
    </p>
  );
}
