import { useEffect, useRef, useState, type ReactNode } from "react";
import type { User } from "../lib/api";
import { GOTO_USER_EVENT, type PresenceUser } from "../editor/collab";
import type { EditorStatus } from "../editor/Editor";
import { useShell } from "@paulbayfield/ui";
import { mod } from "../lib/platform";
import { useSettings } from "../lib/settings";
import { MenuList, type MenuEntry } from "./Menu";
import { Avatar, HoverCard, PresenceCard } from "./Avatar";
import { userDetails, type Collection } from "../lib/api";
import { EntityIcon } from "./EntityIcon";
import { ArrowLeft, ArrowRight, Columns, Eye, EyeOff, ListTree, Maximize, Minimize, More, Star, WinMaximize, WinMinimize, X } from "./icons";

export interface Crumb {
  label: string;
  onClick?: () => void;
}

/** The page's buttons in the shared toolbar (@paulbayfield/ui), between the title and the account menu. */
interface ActionsProps {
  presence: PresenceUser[];
  /** People who have edited the open page; shown faded unless they're here now. */
  collaborators?: User[];
  /** The open page, for the hover cards' "last edited / viewed" lines. */
  documentId?: string;
  starred?: boolean;
  onToggleStar?: () => void;
  /** The page's "…" menu; buttons that don't fit the header move into it. */
  docMenu?: MenuEntry[];
  /** Shown for drafts. */
  publish?: ReactNode;
  share?: ReactNode;
  user: User;
  /** Split view: two pages side by side. */
  split: boolean;
  onToggleSplit: () => void;
  /** The notifications bell. */
  notifications?: ReactNode;
  onToggleFocus: () => void;
}

/** Below this header width the less used buttons (focus, star, split) move into the "…" menu. */
const COMPACT = 720;
/** Below this one only the page's own name, the menu and the essentials are left. */
const NARROW = 500;

/** How much room the toolbar has (the sidebar and a docked panel take their share of the window). */
function useToolbarRoom() {
  const { toolbarWidth: width } = useShell();
  return { compact: width > 0 && width < COMPACT, narrow: width > 0 && width < NARROW };
}

/** Before the title: back and forward, as in a browser. */
export function NavButtons(p: { canBack: boolean; canForward: boolean; onBack: () => void; onForward: () => void }) {
  const { t } = useSettings();
  return (
    <div className="button-group nav-buttons">
      <button className="icon-button" disabled={!p.canBack} title={`${t("back")} (Alt+←)`} onClick={p.onBack}>
        <ArrowLeft />
      </button>
      <button className="icon-button" disabled={!p.canForward} title={`${t("forward")} (Alt+→)`} onClick={p.onForward}>
        <ArrowRight />
      </button>
    </div>
  );
}

/** The title: where the page is (fewer levels when there's little room), and whether it's saved. */
export function Crumbs({ crumbs: all, status }: { crumbs: Crumb[]; status?: EditorStatus }) {
  const { compact, narrow } = useToolbarRoom();
  const crumbs = narrow ? all.slice(-1) : compact ? all.slice(-2) : all;
  return (
    <>
      <nav className="crumbs" data-tauri-drag-region>
        {crumbs.map((c, i) => (
          <span key={i} className="crumb" data-tauri-drag-region={c.onClick ? undefined : true}>
            {i > 0 && <span className="crumb-sep">/</span>}
            {c.onClick ? (
              <button className="crumb-link" onClick={c.onClick}>
                {c.label}
              </button>
            ) : (
              <span className="crumb-current" data-tauri-drag-region>
                {c.label}
              </span>
            )}
          </span>
        ))}
      </nav>
      <StatusDot status={status} />
    </>
  );
}

function FocusButton({ focus, onToggle }: { focus: boolean; onToggle: () => void }) {
  const { t } = useSettings();
  return (
    <button className={`icon-button focus-toggle${focus ? " active" : ""}`} title={`${t(focus ? "exitFocusMode" : "focusMode")} (${mod}+Shift+F)`} aria-pressed={focus} onClick={onToggle}>
      {focus ? <Minimize /> : <Maximize />}
    </button>
  );
}

/** Focus mode's toolbar: only the way out, and the table of contents when on a page. */
export function FocusBar(p: { onToggleFocus: () => void; focusToc?: boolean; onToggleFocusToc: () => void }) {
  const { t } = useSettings();
  return (
    <>
      <FocusButton focus onToggle={p.onToggleFocus} />
      {p.focusToc !== undefined && (
        <button className={`icon-button focus-toggle${p.focusToc ? " active" : ""}`} title={`${t("contents")} (.)`} aria-pressed={p.focusToc} onClick={p.onToggleFocusToc}>
          <ListTree />
        </button>
      )}
    </>
  );
}

export function ToolbarActions(p: ActionsProps) {
  const { t } = useSettings();
  const { compact, narrow } = useToolbarRoom();
  const overflow: MenuEntry[] = compact
    ? [
        ...(p.onToggleStar ? [{ label: t(p.starred ? "unstar" : "star"), icon: <Star size={15} filled={p.starred} />, onClick: p.onToggleStar }] : []),
        { label: t("focusMode"), icon: <Maximize size={15} />, kbd: `${mod}+Shift+F`, onClick: p.onToggleFocus },
        { label: t("splitView"), icon: <Columns size={15} />, checked: p.split, onClick: p.onToggleSplit },
      ]
    : [];
  const menu = [...overflow, ...(overflow.length && p.docMenu?.length ? [{ kind: "separator" } as const] : []), ...(p.docMenu ?? [])];
  return (
    <>
      {!narrow && <Presence users={p.presence} collaborators={p.collaborators ?? []} me={p.user} documentId={p.documentId} max={compact ? 3 : MAX_FACES} />}
      {!compact && <FocusButton focus={false} onToggle={p.onToggleFocus} />}
      {!compact && p.onToggleStar && (
        <button className={`icon-button${p.starred ? " active starred" : ""}`} title={t(p.starred ? "unstar" : "star")} onClick={p.onToggleStar}>
          <Star filled={p.starred} />
        </button>
      )}
      {p.share}
      {p.publish}
      {menu.length > 0 && <DropdownMenu title={t("more")} items={menu} />}
      {p.notifications}
      {!compact && (
        <button className={`icon-button${p.split ? " active" : ""}`} title={t(p.split ? "closeSplitView" : "splitView")} aria-pressed={p.split} onClick={p.onToggleSplit}>
          <Columns />
        </button>
      )}
    </>
  );
}

function StatusDot({ status }: { status?: EditorStatus }) {
  const { t } = useSettings();
  if (!status || status === "connected" || status === "loading") return null;
  const label =
    status === "connecting"
      ? t("statusConnecting")
      : status === "offline"
        ? t("statusOffline")
        : status === "outdated"
          ? t("statusOutdated")
          : status === "denied"
            ? t("statusDenied")
            : t("readOnly");
  return (
    <span className={`status-dot ${status}`} title={label}>
      {status === "connecting" ? <span className="spinner" /> : <span className="dot" />}
      <span className="status-label">{status === "connecting" ? t("statusConnecting") : status === "offline" ? "Offline" : t("readOnly")}</span>
    </span>
  );
}

interface Face {
  id: string;
  name: string;
  color: string;
  /** Their position in the page is known (see `PresenceUser.located`). */
  located?: boolean;
  avatarUrl?: string | null;
  status: "editing" | "viewing" | "away";
}

function PresenceAvatar({ face, documentId }: { face: Face; documentId?: string }) {
  const [avatarUrl, setAvatarUrl] = useState<string | null>(face.avatarUrl ?? null);
  useEffect(() => {
    if (face.avatarUrl !== undefined) return;
    void userDetails(face.id)
      .then((d) => setAvatarUrl(d.avatarUrl))
      .catch(() => {});
  }, [face.id, face.avatarUrl]);
  return (
    <HoverCard
      card={() => (
        <PresenceCard
          userId={face.id}
          name={face.name}
          color={face.color}
          status={face.status}
          documentId={documentId}
          onGoTo={
            face.located && documentId
              ? () => window.dispatchEvent(new CustomEvent(GOTO_USER_EVENT, { detail: { userId: face.id, documentId } }))
              : undefined
          }
        />
      )}
    >
      <span className={`presence-avatar ${face.status}`} style={{ ["--c" as string]: face.color }}>
        <Avatar user={{ name: face.name, color: face.color, avatarUrl }} size={24} />
      </span>
    </HoverCard>
  );
}

const MAX_FACES = 6;

/**
 * Who is here now, then who has edited the page before (as Outline's header does). You're left
 * out: your account picture sits right next to them.
 */
function Presence({ users, collaborators, me, documentId, max }: { users: PresenceUser[]; collaborators: User[]; me: User; documentId?: string; max: number }) {
  const faces: Face[] = users.filter((u) => u.id !== me.id).map((u) => ({ id: u.id, name: u.name, color: u.color, status: u.editing ? "editing" : "viewing", located: u.located }));
  for (const c of collaborators) {
    if (c.id === me.id) continue;
    const here = faces.find((f) => f.id === c.id);
    if (here) here.avatarUrl ??= c.avatarUrl;
    else faces.push({ id: c.id, name: c.name, color: c.color, avatarUrl: c.avatarUrl, status: "away" });
  }
  if (!faces.length) return null;
  // Someone else's cursor is in the page: their name may cover lines, so it can be shrunk.
  const othersEditing = faces.some((f) => f.status === "editing");
  return (
    <div className="presence">
      {faces.slice(0, max).map((f) => (
        <PresenceAvatar key={f.id} face={f} documentId={documentId} />
      ))}
      {faces.length > max && <span className="presence-more">+{faces.length - max}</span>}
      {othersEditing && <CursorNamesToggle />}
    </div>
  );
}

function CursorNamesToggle() {
  const { t, settings, update } = useSettings();
  const min = settings.minimiseCursorNames;
  const label = t(min ? "showCursorNames" : "hideCursorNames");
  return (
    <button className="icon-button small presence-names" aria-label={label} aria-pressed={min} title={label} onClick={() => update({ minimiseCursorNames: !min })}>
      {min ? <EyeOff size={14} /> : <Eye size={14} />}
    </button>
  );
}

/** An element's width, kept up to date as it resizes (0 until it's measured). */

export function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && close();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return ref;
}

/**
 * Publishes a draft. A draft that isn't in a collection yet asks which one to publish it in.
 */
export function PublishButton({ collections, collectionId, onPublish }: { collections: Collection[]; collectionId: string | null; onPublish: (collectionId: string) => Promise<void> }) {
  const { t } = useSettings();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const publish = async (id: string) => {
    setOpen(false);
    setBusy(true);
    try {
      await onPublish(id);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="menu-anchor" ref={ref}>
      <button className="primary-button publish-button" disabled={busy} onClick={() => (collectionId ? void publish(collectionId) : setOpen(!open))}>
        {busy ? t("publishing") : t("publish")}
      </button>
      {open && (
        <div className="menu" role="menu">
          <div className="menu-label">{t("publishIn")}</div>
          {collections.map((c) => (
            <button key={c.id} onClick={() => void publish(c.id)}>
              <span className="menu-item-icon">
                <EntityIcon icon={c.icon} color={c.color} size={16} fallback={<span className="collection-dot" style={{ ["--c" as string]: c.color ?? "var(--primary)" }} />} />
              </span>
              <span className="menu-item-label">{c.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** A "…" button with a dropdown. */
export function DropdownMenu({ items, title }: { items: MenuEntry[]; title: string }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  return (
    <div className="menu-anchor" ref={ref}>
      <button className={`icon-button${open ? " active" : ""}`} title={title} onClick={() => setOpen(!open)}>
        <More />
      </button>
      {open && (
        <div className="menu doc-menu" role="menu">
          <MenuList items={items} onClose={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}


export function WindowControls() {
  const { t } = useSettings();
  const run = (action: "minimize" | "toggleMaximize" | "close") => async () => {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow()[action]();
  };
  return (
    <div className="window-controls">
      <button aria-label={t("minimize")} onClick={run("minimize")}>
        <WinMinimize size={14} />
      </button>
      <button aria-label={t("maximize")} onClick={run("toggleMaximize")}>
        <WinMaximize size={12} />
      </button>
      <button className="close" aria-label={t("close")} onClick={run("close")}>
        <X size={14} />
      </button>
    </div>
  );
}
