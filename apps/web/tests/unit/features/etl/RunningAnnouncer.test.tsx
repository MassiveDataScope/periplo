import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import { NoticeCenter } from "@massivedatascope/loom-front/core";
import { AppNotices, NoticesContext } from "../../../../src/app/notices";
import { createI18n } from "../../../../src/i18n";
import { RunningAnnouncer } from "../../../../src/features/etl/RunningAnnouncer";
import type { Etl, RunningRun } from "../../../../src/features/etl/useEtl";

const i18n = await createI18n();

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-23T10:00:00.000Z"));
});

const run: RunningRun = {
  id: "r1",
  name: "r1",
  etl: "orders_sync_hourly",
  state: "RUNNING",
  start_at: "2026-09-23T09:58:00.000Z",
  attempt_started_at: "2026-09-23T09:58:00.000Z",
  expected_start_at: null,
  waiting_since: null,
  created_by: "prefect-scheduler",
  trigger: "scheduled",
  current: null,
  typical_seconds: 300,
};

const NO_STATES = new Map<string, RunningRun["state"]>();

/** The dashboard's list as far as the announcer reads it: each run's state among its ETL's recent runs. */
function listing(states: ReadonlyMap<string, RunningRun["state"]>): Etl[] {
  return [...states].map(([id, state]) => ({
    id: `etl-${id}`,
    name: `etl-${id}`,
    flow_name: "flow",
    description: null,
    tags: [],
    paused: false,
    schedule: null,
    parameters: {},
    last_run: null,
    recent: [{ id, state, run_count: 1, expected_start_at: null, start_at: null, attempt_started_at: null, end_at: null, attempts: null }],
    next_run_at: null,
    schedule_inactive: false,
    accepts_processes: false,
    external_url: null,
    triggered_by: null,
    triggers: [],
    archived: null,
  }));
}

function announcer(notices: NoticeCenter, running: readonly RunningRun[], states: ReadonlyMap<string, RunningRun["state"]> = NO_STATES) {
  return (
    <I18nextProvider i18n={i18n}>
      <NoticesContext value={notices}>
        <RunningAnnouncer running={running} etls={listing(states)} />
      </NoticesContext>
    </I18nextProvider>
  );
}

const liveRegion = (): Element | null => document.querySelector('[aria-live="polite"]');

/** What the centre shows, as far as these tests tell notices apart. */
const raised = (notices: NoticeCenter) => notices.getSnapshot().visible.map(({ notice }) => ({ tone: notice.tone, title: notice.title }));

describe("RunningAnnouncer", () => {
  it("says nothing about the runs already going when the page opens", () => {
    const notices = new NoticeCenter();
    render(announcer(notices, [run]));
    expect(liveRegion()?.textContent).toBe("");
    expect(raised(notices)).toEqual([]);
  });

  it("announces a start once, without a notice, and the clock ticking does not repeat it", () => {
    const notices = new NoticeCenter();
    const { rerender } = render(announcer(notices, []));
    rerender(announcer(notices, [run]));
    expect(liveRegion()?.textContent).toBe("orders_sync_hourly started.");
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(liveRegion()?.textContent).toBe("orders_sync_hourly started.");
    expect(raised(notices)).toEqual([]);
  });

  it("says how long a run retried from Prefect's UI took in its last attempt, not since its first start", () => {
    const notices = new NoticeCenter();
    const retried: RunningRun = { ...run, start_at: "2026-09-23T03:00:00.000Z", attempt_started_at: "2026-09-23T09:58:00.000Z" };
    const { rerender } = render(announcer(notices, [retried]));
    rerender(announcer(notices, [], new Map([["r1", "COMPLETED"]])));
    expect(raised(notices)).toEqual([{ tone: "success", title: "orders_sync_hourly completed in 2m 00s." }]);
  });

  it.each([
    ["a completed run as a success, with how long it took", "COMPLETED", "success", "orders_sync_hourly completed in 2m 00s."],
    ["a failed run, looked up by its id, as an error", "FAILED", "error", "orders_sync_hourly failed after 2m 00s."],
    ["a cancelled run as a warning that it stopped, never that it completed", "CANCELLED", "warning", "orders_sync_hourly stopped after 2m 00s."],
  ] as const)("raises a notice for %s", (_what, state, tone, title) => {
    const notices = new NoticeCenter();
    const { rerender } = render(announcer(notices, [run]));
    rerender(announcer(notices, [], new Map([["r1", state]])));
    expect(raised(notices)).toEqual([{ tone, title }]);
  });

  it("raises a plain notice for a run that ended, without claiming an outcome it does not know yet", () => {
    const notices = new NoticeCenter();
    const { rerender } = render(announcer(notices, [run]));
    rerender(announcer(notices, []));
    expect(raised(notices)).toEqual([{ tone: "info", title: "orders_sync_hourly finished after 2m 00s." }]);
  });

  it("stops saying a run started once that run is over", () => {
    const notices = new NoticeCenter();
    const { rerender } = render(announcer(notices, []));
    rerender(announcer(notices, [run]));
    expect(liveRegion()?.textContent).toBe("orders_sync_hourly started.");

    rerender(announcer(notices, [], new Map([["r1", "COMPLETED"]])));

    expect(liveRegion()?.textContent).toBe("");
    expect(raised(notices)).toEqual([{ tone: "success", title: "orders_sync_hourly completed in 2m 00s." }]);
  });

  it("shows the end of a run in the page's notice region, composed as the application composes it", () => {
    const notices = new NoticeCenter();
    const composed = (running: readonly RunningRun[], states: ReadonlyMap<string, RunningRun["state"]> = NO_STATES) => (
      <I18nextProvider i18n={i18n}>
        <AppNotices center={notices}>
          <RunningAnnouncer running={running} etls={listing(states)} />
        </AppNotices>
      </I18nextProvider>
    );
    const { rerender } = render(composed([run]));

    rerender(composed([], new Map([["r1", "FAILED"]])));

    const region = screen.getByRole("region", { name: "Notifications (F8)" });
    const notice = within(region).getByRole("listitem");
    expect(notice.getAttribute("data-tone")).toBe("error");
    expect(within(notice).getByText("Error")).toBeTruthy();
    expect(within(notice).getByText("orders_sync_hourly failed after 2m 00s.")).toBeTruthy();
    expect(within(region).getByRole("alert").textContent).toBe("Error: orders_sync_hourly failed after 2m 00s.");
    expect(liveRegion()?.textContent).toBe("");
  });

  it("leaves the end of a run to its notice, so it is not announced twice", () => {
    const notices = new NoticeCenter();
    const { rerender } = render(announcer(notices, [run]));
    rerender(announcer(notices, [], new Map([["r1", "COMPLETED"]])));
    expect(liveRegion()?.textContent).toBe("");
  });

  it("announces the start and raises the notice of the finish when both arrive in the same poll", () => {
    const notices = new NoticeCenter();
    const next: RunningRun = { ...run, id: "r2", etl: "returns_daily" };
    const { rerender } = render(announcer(notices, [run]));
    rerender(announcer(notices, [next], new Map([["r1", "COMPLETED"]])));
    expect(liveRegion()?.textContent).toBe("returns_daily started.");
    expect(raised(notices)).toEqual([{ tone: "success", title: "orders_sync_hourly completed in 2m 00s." }]);
  });

  it("names each notice after its run, so the product can withdraw it and two runs never share one", () => {
    const notices = new NoticeCenter();
    const other: RunningRun = { ...run, id: "r2", etl: "returns_daily" };
    const { rerender } = render(announcer(notices, [run, other]));
    rerender(announcer(notices, [], new Map([["r1", "FAILED"], ["r2", "FAILED"]])));
    expect(notices.getSnapshot().visible.map(({ notice }) => notice.id)).toEqual(["etl-run:r1", "etl-run:r2"]);
  });
});
