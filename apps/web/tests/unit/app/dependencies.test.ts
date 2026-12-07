import { Decimal, makeData, makeVector, Table } from "apache-arrow";
import { describe, expect, it } from "vitest";
import { createDependencies } from "../../../src/app/dependencies";

const BASE_URL = "http://localhost/api/v1";

describe("createDependencies and the language of the cells", () => {
  /** One decimal(10, 2) cell holding 10.50, as a producer would send it. */
  const decimalTable = new Table({
    amount: makeVector(makeData({ type: new Decimal(2, 10, 128), length: 1, data: Uint32Array.of(1050, 0, 0, 0) })),
  });

  function cellOfFirstRow(options: { locale?: string }) {
    const session = createDependencies({ baseUrl: BASE_URL, ...options }).createQuerySession();
    const batch = decimalTable.batches[0];
    if (!batch) throw new Error("fixture has no batch");
    session.resource.open(batch.schema);
    session.resource.push(batch);
    const cell = session.resource.cell(0, 0);
    const seen = { text: cell.text, fullText: cell.fullText() };
    session.dispose();
    return seen;
  }

  it("shows a decimal with the locale's comma and keeps the exact text for the copy", () => {
    expect(cellOfFirstRow({ locale: "es-ES" })).toEqual({ text: "10,50", fullText: "10.50" });
  });

  it("shows the exact text, as before, when no locale is given", () => {
    expect(cellOfFirstRow({})).toEqual({ text: "10.50", fullText: "10.50" });
  });
});
