// Copying and plain pasting. Ctrl+C puts Markdown in the clipboard's text (the HTML next to it keeps
// the full formatting for rich editors, this one included). Ctrl+Shift+C copies the raw text, and
// Ctrl+Shift+V pastes the raw text: what
// was copied here loses its Markdown again, and anything else is inserted exactly as it is.

import { Plugin, type EditorState } from "prosemirror-state";
import type { Node, Slice } from "prosemirror-model";
import type { EditorView } from "prosemirror-view";
import { toMarkdown, type PMNode } from "../../server/src/markdown";
import { editorAt } from "./registry";
import { schema } from "./schema";

const { nodes, marks } = schema;

/** A slice's text without any syntax. */
export const sliceToText = (slice: Slice): string => slice.content.textBetween(0, slice.content.size, "\n\n");

/** The text block a slice lies within (a few words, a line…), or null when it spans several blocks. */
function singleTextblock(slice: Slice): Node | null {
  let content = slice.content;
  for (let depth = 1; depth <= Math.min(slice.openStart, slice.openEnd) && content.childCount === 1; depth++) {
    const node = content.firstChild!;
    if (node.isTextblock) return node;
    content = node.content;
  }
  return null;
}

/** Only paragraphs of bare text: Markdown would add nothing but backslashes. */
function isUnformatted(slice: Slice): boolean {
  let bare = true;
  slice.content.descendants((node) => {
    if (node.isText) bare &&= node.marks.every((m) => m.type === marks.comment || (m.type === marks.link && m.attrs.href === node.text));
    else bare &&= node.type === nodes.paragraph || node.type === nodes.br;
    return bare;
  });
  return bare;
}

/** Drops what only means something to Outline: its lone backslash for an empty line, and image sizes. */
function portable(node: PMNode): PMNode {
  const attrs = node.type === "image" ? { ...node.attrs, width: null, height: null } : node.attrs;
  if (!node.content) return { ...node, attrs };
  const filled = node.content.filter((n) => n.type !== "paragraph" || n.content?.length);
  return { ...node, attrs, content: (filled.length ? filled : node.content).map(portable) };
}

/** A copied slice as Markdown. `wholeBlock`: the selection covers all of the block it's in. */
export function sliceToMarkdown(slice: Slice, wholeBlock = false): string {
  const block = singleTextblock(slice);
  let content: PMNode[] = (slice.content.toJSON() as PMNode[] | null) ?? [];
  if (block) {
    // Part of a code block, or of some inline code: the code itself.
    let code = !!block.type.spec.code;
    if (!code && block.childCount) {
      code = true;
      block.forEach((n) => (code &&= !!marks.code_inline.isInSet(n.marks)));
    }
    if (code) return block.textContent;
    // A few words of a heading, a list item or a cell: just them, without the block's own syntax.
    const heading = block.type === nodes.heading && wholeBlock;
    if (!heading) {
      if (isUnformatted(singleParagraph(block))) return sliceToText(slice);
      content = [{ type: "paragraph", content: block.content.toJSON() as PMNode[] }];
    }
  } else {
    if (isUnformatted(slice)) return sliceToText(slice);
    const first = slice.content.firstChild;
    // Selected table cells come as rows, and a selected image or mention on its own.
    if (first?.type === nodes.tr) content = [{ type: "table", content }];
    else if (first?.isInline) content = [{ type: "paragraph", content }];
  }
  return toMarkdown(portable({ type: "doc", content })).trimEnd();
}

const singleParagraph = (block: Node): Slice => nodes.doc.create(null, nodes.paragraph.create(null, block.content)).slice(0);

/** Does the selection cover all of the text block it's in? */
function coversBlock({ selection: { $from, $to } }: EditorState): boolean {
  return $from.sameParent($to) && $from.parentOffset === 0 && $to.parentOffset === $to.parent.content.size;
}

const normalize = (text: string) => text.replace(/\r\n?/g, "\n").trimEnd();

/** The last copy made in the app, to tell its Markdown from text copied elsewhere. */
let lastCopy: { markdown: string; text: string } | null = null;

/** The selection as raw text, for "Copy as plain text". */
export const selectedText = (state: EditorState): string => sliceToText(state.selection.content());

/** Ctrl+Shift+C: copies the selection as raw text, in an editor (read-only too) or anywhere else.
 * Returns false when there's nothing to act on, to leave the key alone. */
export function copyPlainText(): boolean {
  const selection = window.getSelection();
  const at = selection?.anchorNode;
  const element = at instanceof Element ? at : at?.parentElement;
  const editor = element && editorAt(element);
  const text = editor ? selectedText(editor.view.state) : (selection?.toString() ?? "");
  if (text) void navigator.clipboard?.writeText(text);
  return !!text || !!editor;
}

/** True while raw text is being pasted: the editors' own paste rules (Markdown, links…) stay out of it. */
let plain = false;
export const isPlainPaste = (): boolean => plain;

/** Pastes `text` as it is, without reading it as Markdown, a link or a table. */
export function pastePlainText(view: EditorView, text: string) {
  const raw = lastCopy && normalize(text) === normalize(lastCopy.markdown) ? lastCopy.text : text;
  if (!raw) return;
  plain = true;
  try {
    view.pasteText(raw);
  } finally {
    plain = false;
  }
}

export function clipboardPlugin(): Plugin {
  // Ctrl+Shift+V was just pressed: the paste event that follows doesn't say so itself.
  let plainKey = false;
  const remember = (view: EditorView) => {
    const { selection } = view.state;
    if (!selection.empty) {
      const slice = selection.content();
      lastCopy = { markdown: sliceToMarkdown(slice, coversBlock(view.state)), text: sliceToText(slice) };
    }
    return false;
  };
  return new Plugin({
    props: {
      clipboardTextSerializer: (slice, view) => sliceToMarkdown(slice, coversBlock(view.state)),
      handleDOMEvents: {
        copy: remember,
        cut: remember,
        keydown(_view, event) {
          plainKey = event.shiftKey && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v";
          return false;
        },
        keyup() {
          plainKey = false;
          return false;
        },
        paste(view, event) {
          const text = event.clipboardData?.getData("text/plain");
          if (!plainKey || !text || !view.editable) return false;
          plainKey = false;
          event.preventDefault();
          pastePlainText(view, text);
          return true;
        },
      },
    },
  });
}
