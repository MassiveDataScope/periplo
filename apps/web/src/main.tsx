import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { NoticeCenter } from "@massivedatascope/loom-front/core";
import "@massivedatascope/loom-front/tokens.css";
import "@massivedatascope/loom-front/styles.css";
import "./brand/fonts.css";
import "./brand/tokens.css";
import { App } from "./app/App";
import { createDependencies } from "./app/dependencies";
import { AppNotices } from "./app/notices";
import { appHistory } from "./app/history";
import { createPreferences } from "./app/preferences";
import { reloadOnStaleChunk } from "./app/stale-chunks";
import { catalogLanguage, createI18n } from "./i18n";

const root = document.getElementById("root");
if (!root) throw new Error("Missing application root");

/** The browser's storage of that kind, or undefined where the browser denies it (reading it throws). */
function browserStorage(kind: "localStorage" | "sessionStorage"): Storage | undefined {
  try {
    return window[kind];
  } catch {
    return undefined;
  }
}

// After a deploy the open page may name chunks that are gone: one reload fetches the new ones.
reloadOnStaleChunk({ target: window, storage: browserStorage("sessionStorage"), reload: () => window.location.reload(), now: Date.now });

// The trail follows the browser from the first entry, before any view reads it or listens to a hashchange.
appHistory.install();

const i18n = await createI18n({ language: import.meta.env.VITE_LANGUAGE });
const dependencies = createDependencies({ baseUrl: import.meta.env.VITE_API_BASE_URL ?? "/api/v1", locale: catalogLanguage(i18n) });
const preferences = createPreferences(browserStorage("localStorage"));
const notices = new NoticeCenter();

createRoot(root).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <AppNotices center={notices}>
        <App dependencies={dependencies} preferences={preferences} />
      </AppNotices>
    </I18nextProvider>
  </StrictMode>,
);
