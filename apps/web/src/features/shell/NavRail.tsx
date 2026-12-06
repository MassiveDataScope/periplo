import { useTranslation } from "react-i18next";
import { type Theme } from "@massivedatascope/loom-front/ui";
import { BrandIcon, type BrandIconName } from "../../brand/icons";
import { usePreferences, type PreferencesStore } from "../../app/preferences";
import { isEtlRoute } from "../../app/etl-routes";
import { href, type Route } from "../../app/routes";
import { useMediaQuery } from "../../app/useMediaQuery";
import type { Brand } from "../../app/brand";
import { Logo } from "./Logo";
import { Wordmark } from "./Wordmark";
import styles from "./NavRail.module.css";
import { NARROW_SCREEN, SIDE_COLUMN_ID, useSideColumnOpen } from "./Shell";

export interface NavRailProps {
  readonly preferences: PreferencesStore;
  readonly route: Route;
  /** Sources whose last discovery did not end well. */
  readonly troubled: number;
  /** Whether the ETL integration is configured; without it the section does not exist. */
  readonly etl: boolean;
  readonly theme: Theme;
  /** The company running this installation, shown under the product mark. */
  readonly brand?: Brand;
  onThemeToggle(): void;
  onSearch(): void;
  /** Toggles the catalog column: open with the filter focused, or folded to its strip. */
  onCatalog(): void;
}

type SectionKind = "home" | "sql" | "join" | "etl" | "discovery";

/** The routes that live under the ETL section: the list, one deployment, one run. */
function sectionOf(route: Route): Route["kind"] {
  return isEtlRoute(route) ? "etl" : route.kind;
}

const THEME_ICONS: Record<Theme, BrandIconName> = {
  system: "monitor",
  light: "sun",
  dark: "moon",
};

/**
 * The product's sections, as a rail. The catalog is not a section: it is the column beside the rail,
 * and its entry here only brings it forward and focuses its filter.
 */
export function NavRail({ preferences, route, troubled, etl, theme, brand, onThemeToggle, onSearch, onCatalog }: NavRailProps) {
  const { t } = useTranslation();
  const { railCollapsed, catalogColumn } = usePreferences(preferences);
  // A narrow screen has no room for the names: collapsed there, whatever was chosen on a wide one.
  const narrow = useMediaQuery(NARROW_SCREEN);
  const collapsed = narrow || railCollapsed;
  // As on screen (a narrow screen's overlay); outside a Shell, the preference.
  const catalogOpen = useSideColumnOpen() ?? catalogColumn === "open";
  const railLabel = railCollapsed ? t("nav.expand") : t("nav.collapse");
  const discoveryLabel = troubled > 0 ? t("nav.discoveryAttention", { count: troubled }) : t("nav.discovery");

  const current = sectionOf(route);
  const section = (kind: SectionKind, icon: BrandIconName, label: string, badge = false, shown = label) => (
    <a className={styles.item} href={href({ kind })} aria-label={label} title={label} aria-current={current === kind ? "page" : undefined}>
      <BrandIcon name={icon} />
      <span className={styles.label}>{shown}</span>
      {badge ? <span aria-hidden="true" className={styles.badge} /> : null}
    </a>
  );

  return (
    <div className={styles.rail} data-collapsed={collapsed}>
      <a className={styles.brand} href={href({ kind: "home" })} aria-label={t("app.name")} title={t("app.name")}>
        {collapsed ? <Logo size="sm" className={styles.logo} /> : <Wordmark className={styles.wordmark} />}
      </a>
      {brand?.name ? (
        <div className={styles.workspace} title={`${t("nav.workspace")}: ${brand.name}`}>
          {brand.logoUrl ? (
            <img className={styles.workspaceLogo} src={brand.logoUrl} alt="" />
          ) : (
            <span aria-hidden="true" className={styles.workspaceInitial}>
              {brand.name.charAt(0)}
            </span>
          )}
          <span className={styles.label}>{brand.name}</span>
        </div>
      ) : null}
      <nav aria-label={t("nav.sections")} className={styles.items}>
        {section("home", "home", t("nav.home"))}
        <button
          type="button"
          className={styles.item}
          title={t("nav.catalogHint")}
          aria-expanded={catalogOpen}
          aria-controls={SIDE_COLUMN_ID}
          onClick={onCatalog}
        >
          <BrandIcon name="catalog" />
          <span className={styles.label}>{t("nav.catalog")}</span>
        </button>
        {section("sql", "sql", t("nav.sql"))}
        {section("join", "join", t("nav.join"))}
        {etl ? section("etl", "pipeline", t("nav.etl")) : null}
        {section("discovery", "discovery", discoveryLabel, troubled > 0, t("nav.discovery"))}
      </nav>
      <p className={styles.seal} title={t("nav.readOnlyHint")}>
        <BrandIcon name="lock" />
        <span className={styles.label}>{t("nav.readOnly")}</span>
      </p>
      <div className={styles.tools}>
        <button type="button" className={styles.tool} aria-label={t("nav.search")} aria-keyshortcuts="Control+K Meta+K" title={t("nav.commandPalette")} onClick={onSearch}>
          <BrandIcon name="search" />
        </button>
        <button type="button" className={styles.tool} aria-label={t("nav.theme", { theme })} title={t("nav.theme", { theme })} onClick={onThemeToggle}>
          <BrandIcon name={THEME_ICONS[theme]} />
        </button>
        {narrow ? null : (
          <button
            type="button"
            className={styles.tool}
            aria-label={railLabel}
            title={railLabel}
            aria-expanded={!railCollapsed}
            onClick={() => preferences.update({ railCollapsed: !railCollapsed })}
          >
            <BrandIcon name="sidebar" />
          </button>
        )}
      </div>
    </div>
  );
}
