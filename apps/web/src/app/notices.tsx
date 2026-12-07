import { createContext, useContext, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { NoticeCenter } from "@massivedatascope/loom-front/core";
import { NoticeRegion } from "@massivedatascope/loom-front/ui";

/** The application's one notice centre, handed down from the composition. Empty outside it. */
export const NoticesContext = createContext<NoticeCenter | null>(null);

/**
 * The centre a screen raises its notices on.
 *
 * @throws Error when no `NoticesContext` gives one: the composition forgot it.
 */
export function useNotices(): NoticeCenter {
  const notices = useContext(NoticesContext);
  if (notices === null) throw new Error("No notice centre: wrap the screen in a NoticesContext.");
  return notices;
}

interface AppNoticesProps {
  readonly center: NoticeCenter;
  /** The application: everything in it reaches the centre with `useNotices`. */
  readonly children: ReactNode;
}

/**
 * The application's notices, composed once at the root: it hands the centre down to the screens and draws, after
 * them, the page's one notice region with its own words from the catalog.
 */
export function AppNotices({ center, children }: AppNoticesProps) {
  const { t } = useTranslation();
  return (
    <NoticesContext value={center}>
      {children}
      <NoticeRegion
        center={center}
        labels={{
          region: t("notices.region"),
          close: t("notices.close"),
          tones: {
            info: t("notices.tones.info"),
            success: t("notices.tones.success"),
            warning: t("notices.tones.warning"),
            error: t("notices.tones.error"),
          },
          announce: (tone, title, detail) =>
            detail === undefined ? t("notices.announce", { tone, title }) : t("notices.announceWithDetail", { tone, title, detail }),
        }}
      />
    </NoticesContext>
  );
}
