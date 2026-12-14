// Device preferences, kept in localStorage: the shared ones (theme, language, layout) from
// @paulbayfield/ui, plus Notes' own (the editor, the open tabs, the desktop app's).

import { createSettings, type BaseSettings } from "@paulbayfield/ui";
import { strings, type StringKey } from "./i18n";
import { notesFormats } from "./formats";

export type { Theme } from "@paulbayfield/ui";

export type EditorFont = "sans" | "serif" | "mono";

export interface Settings extends BaseSettings {
  /** Documents use the full window width instead of a reading column. */
  fullWidth: boolean;
  /** A document's sub-pages are listed under it. */
  subPages: boolean;
  /** The table of contents follows the page: the heading being read is highlighted and kept in view. */
  tocSync: boolean;
  font: EditorFont;
  fontSize: number;
  spellcheck: boolean;
  /** Corrects misspelled words as you type, from Windows' autocorrect list (desktop on Windows). */
  autocorrect: boolean;
  /** Collaborators' cursors show a small dot instead of their name (the name shows on hover). */
  minimiseCursorNames: boolean;
  /** Ids of expanded rows in the sidebar tree. */
  expanded: string[];
  /** Sidebar sections the user folded ("starred", or a collection id). */
  folded: string[];
  /** Desktop: last server signed in to. */
  lastServer: string;
  /** Reopened on launch: the open tab's page. */
  lastPath: string;
  /** Reopened on launch: every open tab's page (both, for a split tab), and which one was open. */
  tabs: string[];
  activeTab: number;
  /** Split view: the left side's share of the width. */
  splitRatio: number;
  /** Desktop: the close button hides the window to the tray instead of quitting. */
  closeToTray: boolean;
  /** Desktop: when launched at startup, stay in the tray. */
  startMinimized: boolean;
  /** A new version the user chose not to be told about again. */
  skippedUpdate: string;
  /** The server (origin) that `lastPath`, `tabs`, `expanded` and `folded` belong to. */
  activeServer: string;
  /** Those settings for the other servers, kept while another one is in use. */
  servers: Record<string, ServerSettings>;
}

/** Settings that only make sense on one server: they name its pages and collections. */
export type ServerSettings = Pick<Settings, "lastPath" | "tabs" | "activeTab" | "expanded" | "folded">;

/** Puts away the current server's own settings and brings back `server`'s. */
export function forServer(s: Settings, server: string): Partial<Settings> {
  if (s.activeServer === server) return {};
  // First run with this setting: what's there belongs to the server in use.
  if (!s.activeServer) return { activeServer: server };
  const servers = { ...s.servers, [s.activeServer]: { lastPath: s.lastPath, tabs: s.tabs, activeTab: s.activeTab, expanded: s.expanded, folded: s.folded } };
  // Saved before tabs existed: no tabs (the last page reopens instead).
  const saved: Partial<ServerSettings> | undefined = servers[server];
  const next: ServerSettings = { lastPath: "", expanded: [], folded: [], tabs: [], activeTab: 0, ...saved };
  delete servers[server];
  return { ...next, servers, activeServer: server };
}

const store = createSettings<Settings, StringKey, ReturnType<typeof notesFormats>>({
  app: "notes",
  defaults: {
    fullWidth: false,
    subPages: true,
    tocSync: true,
    font: "sans",
    fontSize: 16,
    spellcheck: true,
    autocorrect: true,
    minimiseCursorNames: false,
    expanded: [],
    folded: [],
    lastServer: import.meta.env.VITE_OUTLINE_URL ?? "notes.bayfield.dev",
    lastPath: "",
    tabs: [],
    activeTab: 0,
    splitRatio: 0.5,
    closeToTray: true,
    startMinimized: true,
    skippedUpdate: "",
    activeServer: "",
    servers: {},
    panel: false,
  },
  strings,
  formats: notesFormats,
  // A custom theme's colours, for Notes' own variables.
  themeVars: (custom) => ({
    ...((custom.colors.bg || custom.colors.text) && { "--bg-weekend": "color-mix(in srgb, var(--bg) 97%, var(--text))" }),
    ...(custom.colors["bg-sidebar"] && { "--code-bg": "var(--bg-sidebar)" }),
  }),
});

export const SettingsProvider = store.SettingsProvider;
export const useSettings = store.useSettings;
