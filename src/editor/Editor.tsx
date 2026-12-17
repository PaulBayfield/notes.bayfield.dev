import { useEffect, useRef, useState, type RefObject } from "react";
import type { Node } from "prosemirror-model";
import { EditorState, Plugin, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet, EditorView } from "prosemirror-view";
import { keymap } from "prosemirror-keymap";
import { dropCursor } from "prosemirror-dropcursor";
import { gapCursor } from "prosemirror-gapcursor";
import { columnResizing, tableEditing } from "prosemirror-tables";
import { mathPlugin } from "@benrbray/prosemirror-math";
import type { HocuspocusProvider } from "@hocuspocus/provider";
import { ySyncPlugin, yCursorPlugin, yUndoPlugin } from "y-prosemirror";
import { docIdFromHref, uploadAttachment, uploadAttachmentFromPath, webUrl, type Attachment, type User } from "../lib/api";
import type { Translate } from "../lib/i18n";
import { isTauri, openExternal, pickFiles } from "../lib/platform";
import { acquire, GOTO_USER_EVENT, presence, shareLastCursor, unknownTypes, userPosition, type CollabStatus, type PresenceUser } from "./collab";
import { BubbleMenu, LINK_EVENT, PasteMenu, SuggestMenu } from "./menus";
import { pasteMenuPlugin, pasteStructured, pasteUrl } from "./paste";
import { clipboardPlugin, isPlainPaste } from "./clipboard";
import { BlockHandle } from "./blockHandle";
import { TableGrips } from "./tableGrips";
import { NotesTableView } from "./tables";
import { nodeViews } from "./nodeviews";
import { editorKeymaps } from "./rules";
import { schema } from "./schema";
import { suggestPlugin } from "./suggest";
import { highlightPlugin } from "./highlight";
import { selectionBoxesPlugin } from "./selection";
import { imageBlocksPlugin } from "./imageBlocks";
import { startComment } from "./comments";
import { registerEditor } from "./registry";
import { findPlugin } from "./find";
import { mermaidEditingPlugin } from "./mermaid";
import { headingPrefixPlugin, setHeadingPrefix, type HeadingPrefixStyle } from "./headingPrefix";
import { looksLikeMarkdown, markdownToSlice } from "./markdown";
import { autocorrectPlugin, refreshSpelling, spellcheckPlugin, SYSTEM_SPELLING } from "./spelling";
import "katex/dist/katex.min.css";
import "@benrbray/prosemirror-math/dist/prosemirror-math.css";

/** Scrolls a position into the middle of the view and briefly highlights its line. */
function revealPosition(view: EditorView, pos: number) {
  const $pos = view.state.doc.resolve(pos);
  // The innermost block (a paragraph, a list item's paragraph, a table cell's...).
  const blockPos = $pos.depth > 0 ? $pos.before($pos.depth) : pos;
  const dom = view.nodeDOM(blockPos);
  const el = dom instanceof HTMLElement ? dom : (view.domAtPos(pos).node.parentElement ?? null);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.remove("presence-flash");
  // Restarts the animation when going to the same place twice.
  void el.offsetWidth;
  el.classList.add("presence-flash");
  setTimeout(() => el.classList.remove("presence-flash"), 1600);
}

/** The webview's own spell check, off where the app checks spelling itself (see `spellcheckPlugin`). */
const webviewSpellcheck = (on: boolean) => on && !SYSTEM_SPELLING;

export interface Heading {
  level: number;
  text: string;
  pos: number;
}

export type EditorStatus = CollabStatus | "loading" | "unsupported";

interface Props {
  docId: string;
  /** The document's path ("/doc/…"), for links to its headings. */
  docUrl?: string;
  server: string;
  token: string;
  user: User;
  editable: boolean;
  spellcheck: boolean;
  /** Show embeds inline (read when the editor is created). */
  embeds: boolean;
  headingPrefix: HeadingPrefixStyle;
  t: Translate;
  refreshToken: () => Promise<string | undefined>;
  onOpenDocument: (id: string, newTab?: boolean) => void;
  onStatus: (status: EditorStatus, detail?: string) => void;
  onPresence: (users: PresenceUser[]) => void;
  onHeadings: (headings: Heading[]) => void;
  onError: (e: unknown) => void;
  /** A draft comment was added over the selection. */
  onStartComment: (id: string) => void;
  /** Commented text was clicked. */
  onCommentClick: (id: string) => void;
  viewRef: RefObject<EditorView | null>;
  /** On a public page, without an account: no uploads, comments or mentions of people, and no copy kept on this device. */
  guest?: boolean;
  /** The document is shown. */
  onReady?: () => void;
}

export function placeholderPlugin(text: string): Plugin {
  return new Plugin({
    props: {
      decorations(state) {
        const { doc, selection } = state;
        const decos: Decoration[] = [];
        const onlyEmpty = doc.childCount === 1 && doc.firstChild!.isTextblock && doc.firstChild!.content.size === 0;
        const $from = selection.$from;
        if (onlyEmpty) decos.push(Decoration.node(0, doc.firstChild!.nodeSize, { class: "is-empty", "data-placeholder": text }));
        else if (selection.empty && $from.parent.type === schema.nodes.paragraph && $from.parent.content.size === 0 && $from.depth > 0) {
          const pos = $from.before();
          decos.push(Decoration.node(pos, pos + $from.parent.nodeSize, { class: "is-empty", "data-placeholder": text }));
        }
        return DecorationSet.create(doc, decos);
      },
    },
  });
}

export function headingsOf(doc: Node): Heading[] {
  const out: Heading[] = [];
  doc.forEach((node, pos) => {
    if (node.type === schema.nodes.heading && node.textContent.trim()) out.push({ level: node.attrs.level, text: node.textContent, pos });
  });
  return out;
}

/** A file to attach: pasted or dropped (a File), or picked on desktop (a path). */
type Upload = () => Promise<Attachment>;

/** Positions kept up to date through every transaction (local or remote), for async inserts. */
interface Tracked {
  pos: number;
}

export function Editor(props: Props) {
  const { docId, viewRef } = props;
  const mountRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<EditorState | null>(null);
  const [view, setView] = useState<EditorView | null>(null);
  const [blocked, setBlocked] = useState<string[] | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<(files: Upload[]) => void>(() => {});
  const providerRef = useRef<HocuspocusProvider | null>(null);

  useEffect(() => {
    let destroyed = false;
    let editorView: EditorView | null = null;
    const tracked = new Set<Tracked>();
    const p = () => propsRef.current;
    p().onStatus("loading");

    // Reuses the document's connection if it's still open from an earlier visit (see collab.ts).
    const lease = acquire({
      server: p().server,
      userId: p().user.id,
      documentId: docId,
      token: p().token,
      guest: p().guest,
      refreshToken: () => p().refreshToken(),
      onStatus: (s) => !destroyed && p().onStatus(s),
    });
    const { collab } = lease;
    /** Not worth keeping open once closed (a document this editor can't show). */
    let discard = false;
    const { provider, fragment } = collab;
    providerRef.current = provider;
    provider.setAwarenessField("user", { id: p().user.id, name: p().user.name, color: p().user.color });
    const onAwareness = () => !destroyed && p().onPresence(presence(provider, p().user.id));
    provider.on("awarenessChange", onAwareness);
    // Where your cursor is, for others to come to (see `shareLastCursor`); not on every keystroke.
    let shareTimer: ReturnType<typeof setTimeout> | undefined;
    const shareCursor = (v: EditorView) => {
      clearTimeout(shareTimer);
      shareTimer = setTimeout(() => !destroyed && !v.isDestroyed && shareLastCursor(v, provider), 300);
    };
    // "Go to" on someone in the header: scrolls to them and flashes the line.
    const onGotoUser = (e: Event) => {
      const { userId, documentId } = (e as CustomEvent<{ userId: string; documentId: string }>).detail;
      const v = viewRef.current;
      if (destroyed || documentId !== docId || !v || v.isDestroyed) return;
      const pos = userPosition(v, provider, userId);
      if (pos !== null) revealPosition(v, pos);
    };
    window.addEventListener(GOTO_USER_EVENT, onGotoUser);

    const openLink = (href: string, newTab = false) => {
      const id = docIdFromHref(href);
      if (id) p().onOpenDocument(id, newTab);
      else if (href.startsWith("/")) void openExternal(webUrl(href));
      else if (!href.startsWith("#")) void openExternal(href);
    };

    const fromFiles = (files: File[]): Upload[] => files.map((file) => () => uploadAttachment(docId, file));
    const upload = (files: Upload[], at: number) => {
      if (p().guest) return p().onError(new Error(p().t("guestNoFiles")));
      const spot: Tracked = { pos: at };
      tracked.add(spot);
      void (async () => {
        for (const send of files) {
          try {
            const att = await send();
            const v = editorView;
            if (!v || destroyed) return;
            const node = att.contentType.startsWith("image/")
              ? schema.nodes.image.create({ src: att.url, alt: null })
              : schema.nodes.attachment.create({ id: att.id, href: att.url, title: att.name, size: att.size, contentType: att.contentType || null });
            const tr = v.state.tr.insert(Math.min(spot.pos, v.state.doc.content.size), node);
            v.dispatch(tr);
            spot.pos = tr.mapping.map(spot.pos);
          } catch (e) {
            p().onError(e);
          }
        }
        tracked.delete(spot);
      })();
    };
    uploadRef.current = (files) => editorView && upload(files, editorView.state.selection.from);

    let headingTimer: ReturnType<typeof setTimeout> | undefined;
    let unregister = () => {};
    const reportHeadings = (s: EditorState) => {
      clearTimeout(headingTimer);
      headingTimer = setTimeout(() => !destroyed && p().onHeadings(headingsOf(s.doc)), 250);
    };

    void collab.ready.then(() => {
      if (destroyed || !mountRef.current) return;
      const unknown = unknownTypes(fragment, schema);
      if (unknown.length) {
        setBlocked(unknown);
        p().onStatus("unsupported", unknown.join(", "));
        discard = true;
        provider.disconnect();
        return;
      }
      const t = p().t;
      const comment = (_s: EditorState, _d: unknown, v?: EditorView) => {
        const id = v && !p().guest && startComment(v, p().user.id);
        if (id) p().onStartComment(id);
        return !!id;
      };
      const editorState = EditorState.create({
        schema,
        plugins: [
          suggestPlugin(),
          ySyncPlugin(fragment),
          yCursorPlugin(provider.awareness),
          yUndoPlugin(),
          keymap({
            "Mod-Alt-m": comment,
            "Mod-Shift-m": comment,
            "Mod-k": (s) => {
              if (s.selection.empty) return false;
              window.dispatchEvent(new Event(LINK_EVENT));
              return true;
            },
            // In a link: opens it.
            "Mod-Enter": (s) => {
              const link = s.selection.empty && schema.marks.link.isInSet(s.selection.$from.marks());
              if (!link) return false;
              openLink(link.attrs.href);
              return true;
            },
          }),
          pasteMenuPlugin(),
          clipboardPlugin(),
          autocorrectPlugin(() => p().spellcheck),
          spellcheckPlugin(() => p().spellcheck && p().editable),
          ...editorKeymaps(),
          mathPlugin,
          selectionBoxesPlugin(),
          imageBlocksPlugin(),
          // Drag a column's right edge to resize it; widths are kept in the cells (`colwidth`), as in Outline.
          columnResizing({ cellMinWidth: 60, View: NotesTableView }),
          tableEditing(),
          highlightPlugin(),
          findPlugin(),
          mermaidEditingPlugin(),
          headingPrefixPlugin(p().headingPrefix),
          dropCursor({ color: "var(--primary)", width: 2 }),
          gapCursor(),
          placeholderPlugin(t("editorPlaceholder")),
        ],
      });
      editorView = new EditorView(mountRef.current, {
        state: editorState,
        editable: () => p().editable,
        nodeViews: nodeViews({ openLink, openDocument: (id, newTab) => p().onOpenDocument(id, newTab), foldedToggles: new Set(), embeds: p().embeds }),
        attributes: { class: "doc-content", spellcheck: String(webviewSpellcheck(p().spellcheck)) },
        // `this`, not `editorView`: y-prosemirror dispatches while the view is still being constructed.
        dispatchTransaction(this: EditorView, tr) {
          const v = this;
          // Yjs can still deliver an update just after the editor was closed.
          if (v.isDestroyed) return;
          const next = v.state.apply(tr);
          v.updateState(next);
          for (const spot of tracked) spot.pos = tr.mapping.map(spot.pos);
          setState(next);
          if (tr.docChanged) reportHeadings(next);
          if (tr.selectionSet && v.hasFocus()) shareCursor(v);
        },
        handleDOMEvents: {
          click(v, event) {
            const marker = (event.target as HTMLElement).closest?.(".comment-marker:not(.draft)");
            if (marker && v.dom.contains(marker)) p().onCommentClick(marker.getAttribute("data-comment-id")!);
            const a = (event.target as HTMLElement).closest?.("a[href]");
            if (!a || !v.dom.contains(a)) return false;
            // Never let the webview navigate. Ctrl+click (or any click when read-only) opens it.
            event.preventDefault();
            if (event.ctrlKey || event.metaKey || !v.editable) openLink(a.getAttribute("href")!);
            return true;
          },
          // A middle click on a link to a page opens it in a new tab.
          auxclick(v, event) {
            const a = event.button === 1 && (event.target as HTMLElement).closest?.("a[href]");
            if (!a || !v.dom.contains(a)) return false;
            event.preventDefault();
            openLink(a.getAttribute("href")!, true);
            return true;
          },
        },
        handlePaste(v, event) {
          if (!v.editable || isPlainPaste()) return false;
          const files = [...(event.clipboardData?.files ?? [])];
          if (files.length) {
            upload(fromFiles(files), v.state.selection.from);
            return true;
          }
          const text = event.clipboardData?.getData("text/plain") ?? "";
          const html = event.clipboardData?.getData("text/html") ?? "";
          const { selection } = v.state;
          if (!text || selection.$from.parent.type.spec.code) return false;
          // A single URL: a link, a mention or an embed.
          if (pasteUrl(v, text, p().user.id)) return true;
          // A spreadsheet range: a table. Code from a code editor: a code block.
          if (pasteStructured(v, event)) return true;
          // Markdown, unless the clipboard also has rich content (a web page, another editor).
          // Code editors put their plain text in HTML too; that still counts as Markdown.
          const fromCodeEditor = /white-space:\s*pre/.test(html) && !html.includes("data-pm-slice");
          if ((!html || fromCodeEditor) && looksLikeMarkdown(text)) {
            const slice = markdownToSlice(text);
            if (slice) {
              v.dispatch(v.state.tr.replaceSelection(slice).scrollIntoView());
              return true;
            }
          }
          return false;
        },
        handleDrop(v, event) {
          const files = [...((event as DragEvent).dataTransfer?.files ?? [])];
          if (!files.length || !v.editable) return false;
          const at = v.posAtCoords({ left: (event as DragEvent).clientX, top: (event as DragEvent).clientY })?.pos ?? v.state.selection.from;
          upload(fromFiles(files), at);
          return true;
        },
      });
      viewRef.current = editorView;
      const view = editorView;
      unregister = registerEditor({ view, comment: () => comment(view.state, null, view) });
      if (import.meta.env.DEV) (window as unknown as { __view: EditorView }).__view = editorView;
      setView(editorView);
      setState(editorView.state);
      // y-prosemirror fills the document right after the view is created.
      setTimeout(() => editorView && !destroyed && p().onHeadings(headingsOf(editorView.state.doc)), 50);
      setTimeout(() => editorView && !destroyed && p().onReady?.(), 50);
    });

    return () => {
      destroyed = true;
      providerRef.current = null;
      unregister();
      clearTimeout(headingTimer);
      provider.off("awarenessChange", onAwareness);
      window.removeEventListener(GOTO_USER_EVENT, onGotoUser);
      clearTimeout(shareTimer);
      editorView?.destroy();
      viewRef.current = null;
      setView(null);
      setState(null);
      setBlocked(null);
      lease.release(discard);
    };
  }, [docId, viewRef]);

  // A guest can introduce themselves while editing.
  const { id: userId, name: userName, color: userColor } = props.user;
  useEffect(() => {
    providerRef.current?.setAwarenessField("user", { id: userId, name: userName, color: userColor });
  }, [userId, userName, userColor]);

  useEffect(() => {
    if (view) setHeadingPrefix(view, props.headingPrefix);
  }, [view, props.headingPrefix]);

  // Editable and spellcheck can change without recreating the editor.
  useEffect(() => {
    if (!view) return;
    view.setProps({ attributes: { class: "doc-content", spellcheck: String(webviewSpellcheck(props.spellcheck)) } });
    refreshSpelling(view);
  }, [view, props.spellcheck, props.editable]);

  /** Clicking the empty space under the document puts the cursor at its end. */
  const onTailClick = () => {
    if (!view || !view.editable) return;
    const { doc } = view.state;
    const last = doc.lastChild;
    let tr = view.state.tr;
    if (!last || last.type !== schema.nodes.paragraph || last.content.size > 0) tr = tr.insert(doc.content.size, schema.nodes.paragraph.create());
    view.dispatch(tr.setSelection(TextSelection.atEnd(tr.doc)).scrollIntoView());
    view.focus();
  };

  if (blocked)
    return (
      <div className="editor-blocked">
        <p>{props.t("unsupportedContent", { types: blocked.join(", ") })}</p>
        <button className="text-button" onClick={() => void openExternal(webUrl(`/doc/${docId}`))}>
          {props.t("openInBrowser")}
        </button>
      </div>
    );

  return (
    <>
      <div ref={mountRef} className={`editor${view ? "" : " loading"}`} />
      {view && <div className="editor-tail" onMouseDown={(e) => (e.preventDefault(), onTailClick())} />}
      {view && state && (
        <>
          <SuggestMenu
            view={view}
            state={state}
            t={props.t}
            self={props.user}
            uploads={!props.guest}
            guest={props.guest}
            pickFile={(images) => {
              if (isTauri) {
                // The system dialog: the webview's own picker can open out of sight on desktop.
                pickFiles(images)
                  .then((paths) => uploadRef.current(paths.map((path) => () => uploadAttachmentFromPath(docId, path))))
                  .catch(props.onError);
              } else if (fileInput.current) {
                fileInput.current.accept = images ? "image/*" : "";
                fileInput.current.click();
              }
            }}
          />
          <PasteMenu view={view} state={state} t={props.t} />
          <BlockHandle view={view} state={state} t={props.t} docUrl={props.docUrl} />
          <TableGrips view={view} state={state} t={props.t} />
          <BubbleMenu
            view={view}
            state={state}
            t={props.t}
            onComment={
              props.guest
                ? undefined
                : () => {
                    const id = startComment(view, props.user.id);
                    if (id) props.onStartComment(id);
                  }
            }
            openLink={(href) => {
              const id = docIdFromHref(href);
              if (id) props.onOpenDocument(id);
              else void openExternal(href.startsWith("/") ? webUrl(href) : href);
            }}
          />
        </>
      )}
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) uploadRef.current(files.map((file) => () => uploadAttachment(docId, file)));
        }}
      />
    </>
  );
}
