import { describe, expect, it } from "vitest";
import { DEFAULT_MAX_RECEIVED_BYTES, ArrowStreamReader } from "@massivedatascope/loom-front/arrow";

describe("@massivedatascope/loom-front package resolution", () => {
  it("resolves the public arrow entry point from the installed package", () => {
    expect(typeof ArrowStreamReader).toBe("function");
    expect(DEFAULT_MAX_RECEIVED_BYTES).toBe(64 * 1024 * 1024);
  });
});
