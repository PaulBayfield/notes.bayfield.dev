// A public page, laid out as the app: the shared pages in a sidebar, the document in the app's own
// editor (read-only, followed live, or edited, as the link allows), its table of contents.

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import type { EditorView } from "prosemirror-view";
import { MOBILE_QUERY, useMediaQuery } from "@paulbayfield/ui";
import { webUrl, type RichText, type User } from "../lib/api";
import { openExternal } from "../lib/platform";
import { useSettings } from "../lib/settings";
import { Avatar } from "../components/Avatar";
import { DatePickerHost } from "../components/DatePicker";
import { EntityIcon } from "../components/EntityIcon";
import { ErrorStack, useErrors } from "../components/Errors";
import { MediaHost } from "../components/MediaHost";
import { TocNav } from "../components/Toc";
import { Tooltips } from "../components/Tooltips";
import { ChevronRight, FileText, PanelLeft } from "../components/icons";
import type { PresenceUser } from "../editor/collab";
import { Editor, headingsOf, type EditorStatus, type Heading } from "../editor/Editor";
import { headingAnchor } from "../editor/editing";
import type { HeadingPrefixStyle } from "../editor/headingPrefix";
import { docFrom, StaticEditor } from "../editor/StaticEditor";
import { useGuest } from "./guest";

const PROJECT_URL = "https://github.com/PaulBayfield/notes.bayfield.dev";

interface SharedNode {
  id: string;
  urlId: string;
  title: string;
  icon: string | null;
  color: string | null;
  href: string;
  children: SharedNode[];
}

interface Live {
  token: string;
  canEdit: boolean;
}

/** What the server puts in the page (server/src/methods/shares.ts). */
export interface ShareData {
  shareId: string;
  brand: { name: string; logo: string | null; home: string };
  title: string;
  icon: string | null;
  color: string | null;
  /** Null on a collection's own page. */
  documentId: string | null;
  collection: { name: string; icon: string | null; color: string | null } | null;
  /** The pages the link opens; empty when there's only this one. */
  tree: SharedNode[];
  content: RichText | null;
  updatedAt: string | null;
  fullWidth: boolean;
  headingPrefix: string | null;
  toc: "left" | "right" | null;
  live: Live | null;
}

const flatten = (nodes: SharedNode[]): SharedNode[] => nodes.flatMap((n) => [n, ...flatten(n.children)]);

export function SharePage({ data }: { data: ShareData }) {
  const { t, f, settings } = useSettings();
  const mobile = useMediaQuery(MOBILE_QUERY);
  const roomForToc = useMediaQuery("(min-width: 1280px)");
  const [sidebar, setSidebar] = useState(!mobile);
  const { errors, push, dismiss } = useErrors();
  const onError = useCallback((e: unknown) => push(e instanceof Error ? e.message : String(e)), [push]);
  const [guest, rename] = useGuest();
  const user = useMemo<User>(() => ({ ...guest, name: guest.name.trim() || t("guest"), avatarUrl: null }), [guest, t]);

  const { tree } = data;
  const pages = useMemo(() => flatten(tree), [tree]);
  const openDocument = useCallback(
    (id: string, newTab = false) => {
      const href = pages.find((d) => d.id === id || d.urlId === id)?.href;
      // A page this link doesn't open: in the app, for who can see it.
      if (!href) void openExternal(webUrl(`/doc/${id}`));
      else if (newTab) void openExternal(new URL(href, location.href).href);
      else location.assign(href);
    },
    [pages],
  );

  // The page as the server sent it shows at once. On a live page, the live document takes its place when it's there.
  const [content, setContent] = useState(data.content);
  const doc = useMemo(() => docFrom(content), [content]);
  const [live, setLive] = useState(data.live);
  const [liveReady, setLiveReady] = useState(false);
  const [notice, setNotice] = useState<"shareEnded" | "shareReadOnlyNow" | null>(null);
  const [status, setStatus] = useState<EditorStatus>("loading");
  const [presence, setPresence] = useState<PresenceUser[]>([]);
  const staticView = useRef<EditorView | null>(null);
  const liveView = useRef<EditorView | null>(null);
  const [liveHeadings, setLiveHeadings] = useState<Heading[]>([]);
  const headings = useMemo(() => (liveReady ? liveHeadings : headingsOf(doc)), [liveReady, liveHeadings, doc]);
  const viewRef = liveReady ? liveView : staticView;

  const askAgain = useCallback(async (): Promise<Live | null> => {
    const res = await fetch(`/s/${data.shareId}/live/${data.documentId}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`${res.status}`);
    return (await res.json()) as Live;
  }, [data.shareId, data.documentId]);

  // Refused: the link was closed, or doesn't allow the same things any more.
  const refused = useRef(0);
  const onDenied = async () => {
    const next = refused.current++ < 5 ? await askAgain().catch(() => null) : null;
    const last = liveView.current?.state.doc.toJSON() as RichText | undefined;
    if (last) setContent(last);
    setLiveReady(false);
    setPresence([]);
    setNotice(!next ? "shareEnded" : live?.canEdit && !next.canEdit ? "shareReadOnlyNow" : null);
    setLive(next);
  };

  const scroller = useRef<HTMLDivElement>(null);
  /** To a heading, from a link to it ("#h-introduction"). */
  const goToAnchor = useCallback((hash: string) => {
    const view = liveView.current ?? staticView.current;
    let anchor = hash.replace(/^#/, "");
    try {
      anchor = decodeURIComponent(anchor);
    } catch {
      // As it is.
    }
    if (!view || !anchor) return;
    const target = headingsOf(view.state.doc).find((h) => headingAnchor(view.state.doc, h.pos) === anchor);
    const dom = target && view.nodeDOM(target.pos);
    if (dom instanceof HTMLElement) dom.scrollIntoView({ block: "start" });
  }, []);
  useEffect(() => {
    const go = () => goToAnchor(location.hash);
    go();
    window.addEventListener("hashchange", go);
    return () => window.removeEventListener("hashchange", go);
  }, [goToAnchor]);
  const onArticleClick = (e: MouseEvent) => {
    const href = (e.target as HTMLElement).closest?.("a[href^='#']")?.getAttribute("href");
    if (!href || (live?.canEdit && !e.ctrlKey && !e.metaKey)) return;
    if (href === location.hash) goToAnchor(href);
    else location.hash = href;
  };

  const tocBeside = data.toc === "left" && roomForToc && headings.length > 0;
  const tocPanel = data.toc === "right" && roomForToc && headings.length > 0;
  const toc = (onPicked?: () => void) => <TocNav headings={headings} viewRef={viewRef} scroller={() => scroller.current} active onPicked={onPicked} />;
  const hasSidebar = tree.length > 0;
  const headingPrefix = (data.headingPrefix ?? "none") as HeadingPrefixStyle;
  const canEdit = !!live?.canEdit && liveReady;

  const brand = (
    <a className="sidebar-row workspace-row share-brand" href={data.brand.home} title={data.brand.name}>
      <Avatar user={{ name: data.brand.name, color: "var(--primary)", avatarUrl: data.brand.logo }} size={22} className="square" />
      <span>{data.brand.name}</span>
    </a>
  );

  return (
    <>
      <div className={`app share-page${settings.minimiseCursorNames ? " cursor-names-min" : ""}`}>
        {hasSidebar && sidebar && (
          <>
            {mobile && <div className="sidebar-backdrop" onClick={() => setSidebar(false)} />}
            <aside className="sidebar" style={{ "--sidebar-w": `${settings.sidebarWidth}px` } as CSSProperties}>
              <div className="sidebar-top">
                <button className="icon-button" title={t("toggleSidebar")} aria-label={t("toggleSidebar")} onClick={() => setSidebar(false)}>
                  <PanelLeft />
                </button>
              </div>
              <nav className="sidebar-nav">{brand}</nav>
              <div className="sidebar-scroll">
                <nav className="tree-group">
                  {data.collection && (
                    <a className={`tree-row collection-row${data.documentId ? "" : " active"}`} href={data.brand.home}>
                      <span className="tree-chevron-space" />
                      <span className="tree-icon">
                        <EntityIcon icon={data.collection.icon} color={data.collection.color} size={18} fallback={<span className="collection-dot" style={{ "--c": data.collection.color ?? "var(--primary)" } as CSSProperties} />} />
                      </span>
                      <span className="tree-title">{data.collection.name}</span>
                    </a>
                  )}
                  <SharedTree nodes={tree} current={data.documentId} depth={data.collection ? 1 : 0} />
                </nav>
              </div>
            </aside>
          </>
        )}
        <main className="main">
          <header className="toolbar">
            {hasSidebar && !sidebar && (
              <button className="icon-button" title={t("toggleSidebar")} aria-label={t("toggleSidebar")} onClick={() => setSidebar(true)}>
                <PanelLeft />
              </button>
            )}
            {!hasSidebar && brand}
            <div className="crumbs">
              {!hasSidebar && <span className="crumb-sep">/</span>}
              <span className="crumb crumb-current">{data.title}</span>
            </div>
            <div className="toolbar-spacer" />
            {live && <LiveBadge status={liveReady ? status : "connecting"} />}
            {presence.length > 0 && (
              <div className="presence">
                {presence.slice(0, 5).map((p) => (
                  <span key={p.id} className={`presence-avatar${p.editing ? " editing" : ""}`} title={p.name} style={{ "--c": p.color } as CSSProperties}>
                    <Avatar user={{ name: p.name, color: p.color, avatarUrl: null }} size={24} />
                  </span>
                ))}
                {presence.length > 5 && <span className="presence-more">+{presence.length - 5}</span>}
              </div>
            )}
            {live?.canEdit && (
              <label className="share-guest" title={t("guestNameHint")} style={{ "--c": guest.color } as CSSProperties}>
                <span className="share-guest-dot" />
                <input className="text-input" aria-label={t("guestName")} placeholder={t("guestName")} maxLength={60} value={guest.name} onChange={(e) => rename(e.target.value)} />
              </label>
            )}
          </header>
          {notice && (
            <div className="banner" role="status">
              <span>{t(notice)}</span>
              <button className="link-button" onClick={() => location.reload()}>
                {t("reload")}
              </button>
            </div>
          )}
          <div className="content notes-content">
            <div className={`doc-scroll${tocBeside ? " toc-beside" : ""}`} ref={scroller}>
              {tocBeside && (
                <aside className="doc-toc-beside" aria-label={t("contents")}>
                  <div className="doc-toc-title">{t("contents")}</div>
                  {toc()}
                </aside>
              )}
              <article className={`doc${data.fullWidth ? " full-width" : ""} font-${settings.font}`} style={{ fontSize: settings.fontSize }} onClick={onArticleClick}>
                {data.icon && (
                  <div className="doc-icon">
                    <EntityIcon icon={data.icon} color={data.color} size={44} fallback={null} />
                  </div>
                )}
                <h1 className="doc-title">{data.title}</h1>
                <div className="doc-meta">{data.updatedAt && <span title={f.dateTime(data.updatedAt)}>{t("edited", { time: f.relative(data.updatedAt) })}</span>}</div>
                {/* No room beside the text: above it. */}
                {data.toc && !roomForToc && headings.length > 1 && (
                  <details className="share-toc">
                    <summary>{t("contents")}</summary>
                    {toc()}
                  </details>
                )}
                {!liveReady && (content || data.documentId) && (
                  <StaticEditor
                    key={content === data.content ? "sent" : "last"}
                    doc={doc}
                    editable={false}
                    placeholder=""
                    t={t}
                    user={user}
                    headingPrefix={headingPrefix}
                    viewRef={staticView}
                    onChange={() => {}}
                    onOpenDocument={openDocument}
                  />
                )}
                {live && data.documentId && (
                  <div hidden={!liveReady}>
                    <Editor
                      key={live.token}
                      guest
                      docId={data.documentId}
                      docUrl={location.pathname}
                      server={location.origin}
                      token={live.token}
                      user={user}
                      editable={canEdit && status !== "outdated" && status !== "unsupported"}
                      spellcheck={settings.spellcheck}
                      embeds
                      headingPrefix={headingPrefix}
                      t={t}
                      refreshToken={async () => (await askAgain())?.token}
                      onOpenDocument={openDocument}
                      onStatus={(s) => {
                        setStatus(s);
                        if (s === "denied") void onDenied();
                      }}
                      onReady={() => setLiveReady(true)}
                      onPresence={setPresence}
                      onHeadings={setLiveHeadings}
                      onError={onError}
                      onStartComment={() => {}}
                      onCommentClick={() => {}}
                      viewRef={liveView}
                    />
                  </div>
                )}
                {!data.documentId && tree.length > 0 && (
                  <section className="sub-pages">
                    <h2 className="sub-pages-title">{t("documents")}</h2>
                    {tree.map((n) => (
                      <a key={n.id} className="doc-row" href={n.href}>
                        <span className="doc-row-icon">
                          <EntityIcon icon={n.icon} color={n.color} size={20} fallback={<FileText size={16} />} />
                        </span>
                        <span className="doc-row-title">{n.title || t("untitled")}</span>
                        {n.children.length > 0 && <span className="doc-row-collection">{n.children.length}</span>}
                      </a>
                    ))}
                  </section>
                )}
                <footer className="share-footer">
                  <span>
                    © {new Date().getFullYear()} {data.brand.name}
                  </span>
                  <a href={PROJECT_URL} target="_blank" rel="noopener">
                    <img src="/favicon.svg" alt="" width={16} height={16} />
                    {t("publishedWith")} <strong>Notes</strong>
                  </a>
                </footer>
              </article>
            </div>
          </div>
        </main>
        {tocPanel && (
          <aside className="panel" aria-label={t("contents")}>
            <div className="panel-header">
              <span className="panel-label">{t("contents")}</span>
            </div>
            <div className="panel-body">{toc()}</div>
          </aside>
        )}
      </div>
      <MediaHost onError={onError} />
      <DatePickerHost />
      <Tooltips />
      <ErrorStack errors={errors} onDismiss={dismiss} />
    </>
  );
}

function LiveBadge({ status }: { status: EditorStatus }) {
  const { t } = useSettings();
  const on = status === "connected";
  return (
    <span className={`status-dot share-live${on ? " on" : ""}`} title={on ? t("shareLiveHint") : undefined}>
      {status === "connecting" || status === "loading" ? <span className="spinner" /> : <span className="dot" />}
      <span className="status-label">{status === "offline" ? t("shareOffline") : status === "connecting" || status === "loading" ? t("statusConnecting") : on ? t("shareLive") : t("readOnly")}</span>
    </span>
  );
}

/** The shared pages. Those on the way to the open one start unfolded, and so do the top ones. */
function SharedTree({ nodes, current, depth }: { nodes: SharedNode[]; current: string | null; depth: number }) {
  return nodes.map((n) => <SharedRow key={n.id} node={n} current={current} depth={depth} />);
}

function SharedRow({ node, current, depth }: { node: SharedNode; current: string | null; depth: number }) {
  const { t } = useSettings();
  const [open, setOpen] = useState(() => depth === 0 || node.id === current || flatten(node.children).some((n) => n.id === current));
  return (
    <div>
      <a className={`tree-row${node.id === current ? " active" : ""}`} style={{ "--depth": depth } as CSSProperties} href={node.href}>
        {node.children.length ? (
          <button
            className={`tree-chevron${open ? " open" : ""}`}
            aria-label={node.title || t("untitled")}
            aria-expanded={open}
            onClick={(e) => {
              e.preventDefault();
              setOpen(!open);
            }}
          >
            <ChevronRight size={12} />
          </button>
        ) : (
          <span className="tree-chevron-space" />
        )}
        <span className="tree-icon">
          <EntityIcon icon={node.icon} color={node.color} size={18} fallback={<FileText size={14} />} />
        </span>
        <span className="tree-title">{node.title || t("untitled")}</span>
      </a>
      {open && node.children.length > 0 && <SharedTree nodes={node.children} current={current} depth={depth + 1} />}
    </div>
  );
}

export function ShareNotFound() {
  const { t } = useSettings();
  return (
    <div className="signin">
      <div className="signin-card">
        <img className="signin-logo" src="/favicon.svg" alt="" />
        <p className="muted">{t("shareNotFound")}</p>
      </div>
    </div>
  );
}
