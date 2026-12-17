// Notes' settings, in the shared dialog (@paulbayfield/ui): the account's pages, then the workspace's,
// as Outline shows them, from the abilities the workspace grants. The pages read the signed-in
// account and workspace (Outline's auth.info) through usePage(), fetched again whenever one opens.
// And the shortcuts list: Notes' own keys, after the shared ones.

import { useEffect, type ReactNode } from "react";
import { ShortcutsPage, type AppShortcut, type SettingsGroup } from "@paulbayfield/ui";
import { can, type User } from "../../lib/api";
import type { AnyKey as StringKey } from "../../lib/i18n";
import { mod } from "../../lib/platform";
import { useSettings } from "../../lib/settings";
import { Activity, AppWindow, BellIcon, Bot, Building, Info, KeyIcon, Keyboard, LayoutTemplate, LinkIcon, Plug, Shield, Sliders, Smile, Upload, User as UserIcon, Users } from "../icons";
import { Loading, SettingsPageContext, type SettingsContextValue } from "./common";
import { AboutPage, NotificationsPage, PreferencesPage, ProfilePage } from "./AccountPages";
import { DetailsPage, ExportPage, SecurityPage } from "./WorkspacePages";
import { GroupsPage, UsersPage } from "./PeoplePages";
import { EmojisPage, SharesPage, TemplatesPage } from "./ContentPages";
import { ApiKeysPage, ApplicationsPage, ConnectedAppsPage, McpPage } from "./IntegrationPages";
import { AuditLogPage } from "./AuditLog";

/** Notes' keys, the shell's included (the panel's Shortcuts tab lists them all). */
const SHORTCUTS: { keys: string[]; label: StringKey }[] = [
  { keys: [`${mod}+K`], label: "scSearch" },
  { keys: [`${mod}+N`], label: "scNewDoc" },
  { keys: [`${mod}+B`, "\\"], label: "scSidebar" },
  { keys: ["."], label: "scPanel" },
  { keys: [`${mod}+Shift+F`, "Esc"], label: "scFocus" },
  { keys: ["Alt+←", "Alt+→"], label: "scBackForward" },
  { keys: [`${mod}+,`], label: "scSettings" },
  { keys: ["/"], label: "scBlocks" },
  { keys: ["@"], label: "scMention" },
  { keys: [":"], label: "scEmoji" },
  { keys: [`${mod}+K`], label: "scLink" },
  { keys: [`${mod}+Alt+M`], label: "scComment" },
  { keys: [`${mod}+B`, "I", "U"], label: "scFormat" },
  { keys: [`${mod}+D`, `${mod}+E`], label: "scStrike" },
  { keys: [`${mod}+C`], label: "copyMarkdown" },
  { keys: [`${mod}+Shift+C`], label: "copyText" },
  { keys: [`${mod}+Shift+V`], label: "pastePlain" },
  { keys: [`${mod}+Alt+1…4`], label: "scHeadings" },
  { keys: [`${mod}+Shift+7/8/9`], label: "scLists" },
  { keys: [`${mod}+Enter`], label: "scCheck" },
  { keys: ["Shift+Enter"], label: "scBreak" },
  { keys: [`${mod}+Click`], label: "scOpenLink" },
];

/** Shown in the panel's Shortcuts tab too. */
export function ShortcutList() {
  const { t } = useSettings();
  return (
    <div className="shortcut-list">
      {SHORTCUTS.map((s) => (
        <div key={s.label + s.keys.join()} className="shortcut">
          <span>{t(s.label)}</span>
          <span className="keys">
            {s.keys.map((k) => (
              <kbd key={k}>{k}</kbd>
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Listed by the shared page itself. */
const SHELL_KEYS = new Set<StringKey>(["scSearch", "scSidebar", "scPanel", "scSettings"]);

/** The shared Shortcuts page with Notes' keys, listed only (Notes handles them itself). */
function NotesShortcutsPage() {
  const { t } = useSettings();
  const shortcuts: AppShortcut[] = SHORTCUTS.filter((s) => !SHELL_KEYS.has(s.label)).map((s) => ({ keys: s.keys, label: t(s.label) }));
  return <ShortcutsPage shortcuts={shortcuts} panel />;
}

interface NavItem {
  id: string;
  label: StringKey;
  icon: ReactNode;
  /** Whether the signed-in user may see the page. */
  visible?: (can: (ability: string) => boolean, me: User) => boolean;
  page: () => ReactNode;
}

const ACCOUNT: NavItem[] = [
  { id: "profile", label: "profile", icon: <UserIcon />, page: () => <ProfilePage /> },
  { id: "preferences", label: "preferences", icon: <Sliders />, page: () => <PreferencesPage /> },
  { id: "notifications", label: "notifications", icon: <BellIcon />, page: () => <NotificationsPage /> },
  { id: "shortcuts", label: "shortcuts", icon: <Keyboard />, page: () => <NotesShortcutsPage /> },
  { id: "mcp", label: "mcp", icon: <Bot />, page: () => <McpPage /> },
  { id: "apiKeys", label: "apiKeys", icon: <KeyIcon />, visible: (can) => can("createApiKey") || can("listApiKeys"), page: () => <ApiKeysPage /> },
  { id: "connectedApps", label: "connectedApps", icon: <Plug />, page: () => <ConnectedAppsPage /> },
  { id: "about", label: "about", icon: <Info />, page: () => <AboutPage /> },
];

const WORKSPACE: NavItem[] = [
  { id: "details", label: "details", icon: <Building />, visible: (can) => can("update"), page: () => <DetailsPage /> },
  { id: "security", label: "security", icon: <Shield />, visible: (can) => can("update"), page: () => <SecurityPage /> },
  // Shown exactly as Outline's own settings do, from the workspace abilities it grants.
  { id: "users", label: "users", icon: <UserIcon />, visible: (can) => can("listUsers"), page: () => <UsersPage /> },
  { id: "groups", label: "groups", icon: <Users />, visible: (can) => can("listGroups"), page: () => <GroupsPage /> },
  { id: "templates", label: "templates", icon: <LayoutTemplate />, visible: (can) => can("readTemplate"), page: () => <TemplatesPage /> },
  { id: "emojis", label: "emojis", icon: <Smile />, visible: (can) => can("update"), page: () => <EmojisPage /> },
  { id: "shares", label: "sharedLinks", icon: <LinkIcon />, visible: (can) => can("listShares"), page: () => <SharesPage /> },
  { id: "applications", label: "applications", icon: <AppWindow />, visible: (can) => can("listOAuthClients"), page: () => <ApplicationsPage /> },
  { id: "audit", label: "auditLog", icon: <Activity />, visible: (_can, me) => me.role === "admin", page: () => <AuditLogPage /> },
  { id: "export", label: "exportTitle", icon: <Upload />, visible: (can) => can("createExport"), page: () => <ExportPage /> },
];

/** The account and workspace for the pages, and a way to fetch them again. */
export interface SettingsHost {
  context: SettingsContextValue | null;
  refresh: () => void;
}

/** A page, once the account is known; opening one fetches it again (it may have changed elsewhere). */
function PageHost({ host, children }: { host: SettingsHost; children: ReactNode }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => host.refresh(), []);
  return host.context ? <SettingsPageContext.Provider value={host.context}>{children}</SettingsPageContext.Provider> : <Loading />;
}

export function useSettingsPages(host: SettingsHost): SettingsGroup[] {
  const { t } = useSettings();
  const ctx = host.context;
  const teamCan = (ability: string) => !!ctx && can(ctx.policies, ctx.team.id, ability);
  const items = (list: NavItem[]) =>
    list
      .filter((i) => !i.visible || (ctx && i.visible(teamCan, ctx.me)))
      .map((i) => ({ id: i.id, label: t(i.label), icon: i.icon, render: () => <PageHost host={host}>{i.page()}</PageHost> }));
  const workspace = ctx ? items(WORKSPACE) : [];
  return [{ label: t("account"), items: items(ACCOUNT) }, ...(workspace.length ? [{ label: ctx?.team.name ?? t("workspace"), items: workspace }] : [])];
}
