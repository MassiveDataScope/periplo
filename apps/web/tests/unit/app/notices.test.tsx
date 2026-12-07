import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { I18nextProvider } from "react-i18next";
import { NoticeCenter } from "@massivedatascope/loom-front/core";
import { AppNotices, useNotices } from "../../../src/app/notices";
import { createI18n } from "../../../src/i18n";

const i18n = await createI18n({
  language: "es",
  extraCatalogs: {
    es: {
      notices: {
        region: "Avisos",
        close: "Cerrar",
        tones: { info: "Información", success: "Hecho", warning: "Aviso", error: "Error" },
        announce: "{{title}} ({{tone}})",
        announceWithDetail: "{{title}}: {{detail}} ({{tone}})",
      },
    },
  },
});

afterEach(cleanup);

function RaiseButton() {
  const notices = useNotices();
  return (
    <button type="button" onClick={() => notices.notify({ tone: "success", title: "Listo" })}>
      raise
    </button>
  );
}

describe("the application's notices", () => {
  it("draws the region with the catalog's words, in the catalog's word order", () => {
    const notices = new NoticeCenter();
    render(
      <I18nextProvider i18n={i18n}>
        <AppNotices center={notices}>
          <p>the application</p>
        </AppNotices>
      </I18nextProvider>,
    );

    act(() => {
      notices.notify({ tone: "success", title: "Listo" });
      notices.notify({ tone: "error", title: "Falló", detail: "sin red" });
    });

    expect(screen.getByText("the application")).toBeTruthy();
    const region = screen.getByRole("region", { name: "Avisos (F8)" });
    expect(within(region).getAllByRole("button", { name: "Cerrar" })).toHaveLength(2);
    expect(within(region).getByRole("status").textContent).toBe("Listo (Hecho)");
    expect(within(region).getByRole("alert").textContent).toBe("Falló: sin red (Error)");
  });

  it("hands the composition's centre to whatever asks for it", () => {
    const notices = new NoticeCenter();
    render(
      <I18nextProvider i18n={i18n}>
        <AppNotices center={notices}>
          <RaiseButton />
        </AppNotices>
      </I18nextProvider>,
    );

    act(() => screen.getByRole("button", { name: "raise" }).click());

    expect(notices.getSnapshot().visible.map(({ notice }) => notice.title)).toEqual(["Listo"]);
  });

  it("refuses to be used where the composition gave it no centre", () => {
    const reported: unknown[] = [];
    const keepReport = (event: ErrorEvent) => {
      event.preventDefault();
      reported.push(event.error);
    };
    window.addEventListener("error", keepReport);

    expect(() => render(<RaiseButton />)).toThrow("NoticesContext");
    window.removeEventListener("error", keepReport);
  });
});
