import type { EditorView } from "prosemirror-view";
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Heading } from "../editor/Editor";
import { useSettings } from "../lib/settings";

/**
 * A document's table of contents: its headings, the one being read highlighted (when following is on),
 * a click scrolls there. In the panel, or beside the document.
 */
export function TocNav({
  headings,
  viewRef,
  scroller,
  active,
  onPicked,
}: {
  headings: Heading[];
  viewRef: RefObject<EditorView | null>;
  /** The element the document scrolls in. */
  scroller: () => HTMLElement | null;
  /** Shown: only then does it follow the reading position. */
  active: boolean;
  onPicked?: () => void;
}) {
  const { t, settings } = useSettings();
  const sync = settings.tocSync;
  const minLevel = Math.min(...headings.map((h) => h.level), 4);
  const current = useCurrentHeading(viewRef, headings, active && sync, scroller);
  // In a long table of contents, the heading being read stays in view.
  const tocRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!sync || current < 0) return;
    tocRef.current?.querySelector<HTMLElement>(".toc-item.active")?.scrollIntoView({ block: "nearest" });
  }, [current, sync]);

  const scrollTo = (pos: number) => {
    const dom = viewRef.current?.nodeDOM(pos);
    if (dom instanceof HTMLElement) dom.scrollIntoView({ behavior: "smooth", block: "start" });
    onPicked?.();
  };

  if (!headings.length) return <p className="panel-note">{t("noHeadings")}</p>;
  return (
    <nav className="toc" ref={tocRef}>
      {headings.map((h, i) => (
        <button
          key={h.pos}
          className={`toc-item${sync && i === current ? " active" : ""}${h.level === minLevel ? " top" : ""}`}
          style={{ ["--indent" as string]: h.level - minLevel }}
          title={h.text}
          onClick={() => scrollTo(h.pos)}
        >
          {h.text || t("untitled")}
        </button>
      ))}
    </nav>
  );
}

/** The heading the reader is at: the last one scrolled past the top third of the page. */
function useCurrentHeading(viewRef: RefObject<EditorView | null>, headings: Heading[], active: boolean, getScroller: () => HTMLElement | null): number {
  const [current, setCurrent] = useState(-1);
  useEffect(() => {
    const scroller = getScroller();
    if (!active || !scroller) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const view = viewRef.current;
      if (!view) return;
      const line = scroller.getBoundingClientRect().top + scroller.clientHeight / 3;
      let found = -1;
      headings.forEach((h, i) => {
        const dom = view.nodeDOM(h.pos);
        if (dom instanceof HTMLElement && dom.getBoundingClientRect().top <= line) found = i;
      });
      setCurrent(found);
    };
    const onScroll = () => (frame ||= requestAnimationFrame(measure));
    measure();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewRef, headings, active]);
  return current;
}
