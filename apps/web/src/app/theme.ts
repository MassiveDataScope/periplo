import { LocalStoragePreferenceStore, ThemePreference } from "@massivedatascope/loom-front/ui";

/** Periplo keeps the key it always used, so no user loses the theme they chose before loom-front. */
export const PERIPLO_THEME_KEY = "periplo.theme";

/** The one theme preference of the app: read once at start, applied from the header's toggle. */
export const periploTheme = new ThemePreference(new LocalStoragePreferenceStore(), PERIPLO_THEME_KEY);
