import { describe, expect, it } from "vitest";
import { type QueryExecution } from "@massivedatascope/loom-front/arrow";
import { ApiError } from "@massivedatascope/loom-front/core";
import type { ErrorNoticeProps } from "@massivedatascope/loom-front/ui";
import { ShownStatus, type GridStatusInput } from "@massivedatascope/loom-front/grid";

const error = (code: string) => new ApiError({ status: 0, code, message: `because ${code}` });
const completed = { kind: "completed", generation: 1, queryId: "q" } as const;

describe("ShownStatus.fromExecution", () => {
  it.each<[QueryExecution, GridStatusInput]>([
    [{ kind: "idle" }, { kind: "idle" }],
    [{ kind: "starting", generation: 1 }, { kind: "running" }],
    [{ kind: "streaming", generation: 1, queryId: "q" }, { kind: "running" }],
    [{ kind: "cancelling", generation: 1 }, { kind: "running" }],
    [{ ...completed, status: { state: "completed", rows: 1, isTruncated: false } }, { kind: "complete" }],
    [{ ...completed, status: { state: "completed", rows: 1, isTruncated: true } }, { kind: "truncated" }],
    [{ kind: "failed", generation: 1, error: error("stream_incomplete") }, { kind: "incomplete", message: "because stream_incomplete" }],
    [{ kind: "failed", generation: 1, error: error("storage") }, { kind: "failed", message: "because storage" }],
    [{ kind: "cancelled", generation: 1 }, { kind: "cancelled" }],
  ])("maps %o", (execution, expected) => {
    expect(ShownStatus.fromExecution(execution)).toEqual(expected);
  });

  it("keeps ApiError assignable to what ErrorNotice accepts", () => {
    // Compile-time guard: the ui area is structural, so drift between the two shapes must break typecheck.
    const accepted: ErrorNoticeProps["error"] = error("any");
    expect(accepted.code).toBe("any");
  });
});
