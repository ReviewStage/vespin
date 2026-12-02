import { Schema as EffectSchema } from "effect";
import { DESCRIPTION_COMMENT_BOUNDS } from "./description-comment-wire.js";

/**
 * page-pick.ts -- a comment's element in a plan's page as drawn: the pick the page's frame runs when a member comments on one of its elements, and the messages the side panel and the frame pass to drive it.
 *
 * A page is drawn in a frame sandboxed to its scripts alone, with an opaque
 * origin, so nothing in the panel reaches its elements. Every server of a
 * page therefore answers it with one more script of our own ahead of the
 * agent's HTML (`withPageScripts`), beside the find's and the link's: at the
 * panel's asking it outlines the element under the pointer, takes the next
 * press for itself rather than the page's, and posts what was pressed back
 * to the panel by its path from the document's root, its words, the
 * heading of the section it stands in, and where it stands in the frame; it
 * outlines the element a thread is on and brings it into view, where the
 * version drawn still holds it, and faintly the one whose pin the pointer
 * is over; it says where each element the panel marks stands, again as the
 * page scrolls, resizes, or changes, so the panel pins the threads on it
 * over the frame, and tints in it the words a thread quotes, with the CSS
 * Custom Highlight API, as the find tints its matches; and it posts the words selected in the
 * page, with where they stand and the element holding them, as a press or
 * a key lets them go, or a finger's rests, and that none are once they go;
 * and it says a press landed in the page that selected nothing, which
 * dismisses a card standing over it, as a press anywhere else does; that
 * a press let go on the words a thread quotes, or in an element a thread is
 * on whole, by the element's path, so a client with no pins opens the
 * threads on it, as the iPhone does; and
 * which element marked the pointer is over, so the panel tells its
 * comments as it does over the element's pin.
 * The outline is a stylesheet the document adopts over an attribute set on
 * the element, so the page's own tree is never rewritten.
 *
 * The script runs among the page's own, so whatever the frame posts is the
 * page's word, not ours: the panel takes a pick only from the frame it drew,
 * only in the shape below, only while it asked for one, and only while the
 * window holds a press of the developer's, which a press in the frame hands
 * the window that framed it (`page-pane.tsx`). A page can still answer a
 * pick with another element than the one pressed, since its scripts share
 * the frame with ours; what it gains is a wrong quote on a comment about
 * itself, since a pick is kept and shown as words and nothing acts on it.
 */

/** The mark every message of the pick wears, setting it apart from whatever else the page posts. */
export const PAGE_PICK_TYPE = "app-page-pick";

/** What the panel asks of the frame. */
export const PAGE_PICK_ACT = {
  /** Outline the element under the pointer and take the next press as the pick. */
  START: "start",
  /** Stop picking, taking no press. */
  STOP: "stop",
  /** Outline the element a path names and bring it into view; an empty path outlines none. */
  SHOW: "show",
  /** Outline faintly the element a path names, as the pointer is over its pin; an empty path outlines none. */
  HINT: "hint",
  /** Say where the elements the marks name stand, now and each time they move, and tint the words selected in them that a thread quotes. */
  MARK: "mark",
  /** Let go of the words selected, as a reply quoting them was pressed. */
  UNSELECT: "unselect",
} as const;

/** A message the panel posts to the frame. */
export type PagePickAsk =
  | {
      readonly type: typeof PAGE_PICK_TYPE;
      readonly act:
        | typeof PAGE_PICK_ACT.START
        | typeof PAGE_PICK_ACT.STOP
        | typeof PAGE_PICK_ACT.UNSELECT;
    }
  | {
      readonly type: typeof PAGE_PICK_TYPE;
      readonly act: typeof PAGE_PICK_ACT.SHOW | typeof PAGE_PICK_ACT.HINT;
      readonly path: string;
    }
  | {
      readonly type: typeof PAGE_PICK_TYPE;
      readonly act: typeof PAGE_PICK_ACT.MARK;
      readonly marks: readonly PageMark[];
    };

/** An element the panel marks: by its path, with the words selected in it that a thread quotes, where one does; an element several threads quote words of is marked once for each. */
export interface PageMark {
  readonly path: string;
  readonly words?: string;
}

/** Where something stands in the frame, in its own viewport's pixels. */
const frameBoxSchema = EffectSchema.Struct({
  left: EffectSchema.Finite,
  top: EffectSchema.Finite,
  right: EffectSchema.Finite,
  bottom: EffectSchema.Finite,
});

export type FrameBox = typeof frameBoxSchema.Type;

const elementPathSchema = EffectSchema.String.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(DESCRIPTION_COMMENT_BOUNDS.MAX_ELEMENT_PATH_CHARS),
);

/** The most characters of a picked element's crop, a base64 JPEG, past what the longest side the script draws makes. */
const MAX_CROP_CHARS = 2_000_000;

/** The longest side, in pixels, of a picked element's crop. */
const CROP_SIDE = 1_200;

/** An element picked in the frame, as it posts it: its path, its words, the heading it stands under, where it stands, and a crop of it. */
const pickedSchema = EffectSchema.Struct({
  path: elementPathSchema,
  quote: EffectSchema.String.check(
    EffectSchema.isPattern(/\S/u),
    EffectSchema.isMaxLength(DESCRIPTION_COMMENT_BOUNDS.MAX_QUOTE_CHARS),
  ),
  section: EffectSchema.String.check(
    EffectSchema.isMaxLength(DESCRIPTION_COMMENT_BOUNDS.MAX_SECTION_CHARS),
  ),
  box: frameBoxSchema,
  /** Whether the quote is words selected in the element rather than the element as a whole. */
  words: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  /** A picture of the element picked as the page drew it, a base64 JPEG; none where the frame could not draw one. */
  crop: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(MAX_CROP_CHARS)),
  ),
});

export type PagePicked = typeof pickedSchema.Type;

/**
 * A message the frame posts to the panel: the element picked; that the pick
 * was let go, by Escape in the page; where each element marked stands, or
 * none where the page holds it no more; the words selected, in the shape
 * of an element picked whose quote they are, or none once they go; that
 * a press landed in the page, selecting nothing; the element marked a
 * press selecting nothing let go in, on the words a thread quotes where it
 * quotes words, the innermost where several hold it, outside a link; or the
 * element marked that the pointer is over, the innermost where several hold
 * it, or none as it leaves them.
 */
export const pagePickAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ type: EffectSchema.Literal(PAGE_PICK_TYPE), picked: pickedSchema }),
  EffectSchema.Struct({
    type: EffectSchema.Literal(PAGE_PICK_TYPE),
    stopped: EffectSchema.Literal(true),
  }),
  EffectSchema.Struct({
    type: EffectSchema.Literal(PAGE_PICK_TYPE),
    marks: EffectSchema.Array(
      EffectSchema.Struct({ path: elementPathSchema, box: EffectSchema.NullOr(frameBoxSchema) }),
    ).check(EffectSchema.isMaxLength(DESCRIPTION_COMMENT_BOUNDS.MAX_THREADS_PER_DESCRIPTION)),
  }),
  EffectSchema.Struct({
    type: EffectSchema.Literal(PAGE_PICK_TYPE),
    selected: EffectSchema.NullOr(pickedSchema),
  }),
  EffectSchema.Struct({
    type: EffectSchema.Literal(PAGE_PICK_TYPE),
    pressed: EffectSchema.Literal(true),
  }),
  EffectSchema.Struct({
    type: EffectSchema.Literal(PAGE_PICK_TYPE),
    opened: elementPathSchema,
  }),
  EffectSchema.Struct({
    type: EffectSchema.Literal(PAGE_PICK_TYPE),
    over: EffectSchema.NullOr(elementPathSchema),
  }),
]);

/**
 * The script the frame runs, ahead of the page's own. It is plain JavaScript
 * in a string because it runs in the page, apart from every bundle of ours.
 * Its listeners stand on the window as a press sets out, ahead of every one
 * the page adds, so while it picks no press reaches the page. An element's
 * path names it by its id where it has one, and otherwise by its place among
 * its siblings of its kind, from the body down; one too long to keep names
 * the nearest element above it that fits. Its words are its text, its
 * whitespace run together, else its label or alternative text, else its
 * kind; its section is the last heading at or before it. An element picked
 * goes with a crop of it: a copy of it, each node's computed style written
 * on it, drawn in an SVG's foreign object onto a canvas over the nearest
 * ground behind it, as a JPEG no longer on a side than `CROP_SIDE`. A page
 * loads no image but its own data, so nothing taints the canvas; a part of
 * an SVG drawing, which paints nothing outside it, and a frame that cannot
 * draw it, or takes more than a second to, send the pick without one.
 */
export const PAGE_PICK_SCRIPT = `(() => {
  "use strict";
  const TYPE = ${JSON.stringify(PAGE_PICK_TYPE)};
  const MAX_PATH = ${DESCRIPTION_COMMENT_BOUNDS.MAX_ELEMENT_PATH_CHARS};
  const MAX_QUOTE = ${DESCRIPTION_COMMENT_BOUNDS.MAX_QUOTE_CHARS};
  const MAX_SECTION = ${DESCRIPTION_COMMENT_BOUNDS.MAX_SECTION_CHARS};
  const MARK = "data-ui-pick";
  const MAX_CROP = ${MAX_CROP_CHARS};
  const CROP_SIDE = ${CROP_SIDE};
  const PRESSES = ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "auxclick", "contextmenu"];
  const WORDS = "ui-comment-words";
  const SLOP = 6;
  const pick = { on: false, hovered: null, shown: null, hinted: null, styled: false };
  const painted = typeof CSS !== "undefined" && CSS.highlights !== undefined && typeof Highlight === "function";

  const post = (message) => parent.postMessage(Object.assign({ type: TYPE }, message), "*");
  const flat = (text) => String(text ?? "").replace(/\\s+/g, " ").trim();
  const cut = (text, most) => (text.length > most ? text.slice(0, most - 1) + "…" : text);

  const style = () => {
    if (pick.styled || typeof CSSStyleSheet !== "function") return;
    const sheet = new CSSStyleSheet();
    sheet.replaceSync("[" + MARK + "] { outline: 2px solid #0a84ff !important; outline-offset: 2px !important; } [" + MARK + "=hover] { cursor: crosshair !important; } [" + MARK + "=hint] { outline-color: rgba(10, 132, 255, 0.45) !important; } ::highlight(" + WORDS + ") { background-color: rgba(255, 196, 0, 0.32); }");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    pick.styled = true;
  };

  // The element hovered or shown moved to another, or to none, each of the two marked for what it now is.
  const mark = (key, element) => {
    const was = pick[key];
    pick[key] = element;
    for (const each of [was, element]) {
      if (each === null) continue;
      const value = each === pick.hovered ? "hover" : each === pick.shown ? "shown" : each === pick.hinted ? "hint" : null;
      if (value === null) {
        each.removeAttribute(MARK);
      } else {
        style();
        each.setAttribute(MARK, value);
      }
    }
  };

  const step = (element) => {
    if (element.id !== "" && typeof CSS !== "undefined" && document.querySelectorAll("#" + CSS.escape(element.id)).length === 1) return "#" + CSS.escape(element.id);
    const tag = element.tagName.toLowerCase();
    if (element === document.body || element === document.documentElement) return tag;
    let place = 1;
    for (let sibling = element.previousElementSibling; sibling !== null; sibling = sibling.previousElementSibling) {
      if (sibling.tagName === element.tagName) place += 1;
    }
    return tag + ":nth-of-type(" + place + ")";
  };

  const pathOf = (element) => {
    const steps = [];
    for (let at = element; at !== null; at = at.parentElement) {
      const one = step(at);
      steps.unshift(one);
      if (one.startsWith("#") || at === document.body || at === document.documentElement) break;
    }
    const path = steps.join(" > ");
    return path.length <= MAX_PATH || element.parentElement === null ? path.slice(0, MAX_PATH) : pathOf(element.parentElement);
  };

  const quoteOf = (element) => {
    const words = flat(element.innerText ?? element.textContent)
      || flat(element.getAttribute("aria-label"))
      || flat(element.getAttribute("alt"))
      || flat(element.getAttribute("title"));
    return cut(words || "<" + element.tagName.toLowerCase() + ">", MAX_QUOTE);
  };

  const sectionOf = (element) => {
    let heading = null;
    for (const each of document.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
      if (each === element || each.contains(element) || (each.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) heading = each;
      else break;
    }
    return heading === null ? "" : cut(flat(heading.textContent), MAX_SECTION);
  };

  const stop = () => {
    pick.on = false;
    mark("hovered", null);
    // Note that the pointer may rest where it was, on an element marked, so that element is told again.
    tellOver(told.at);
  };

  const target = (event) => (event.target instanceof Element ? event.target : null);

  // A copy of a node with its computed style written on it, its children copied the same way; a canvas becomes the picture it holds.
  const styled = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return node.cloneNode();
    if (!(node instanceof Element)) return null;
    if (node instanceof HTMLCanvasElement) {
      const picture = document.createElement("img");
      try { picture.src = node.toDataURL(); } catch { return null; }
      picture.setAttribute("style", "width:" + node.clientWidth + "px;height:" + node.clientHeight + "px");
      return picture;
    }
    const copy = node.cloneNode(false);
    if (copy instanceof HTMLScriptElement) return null;
    copy.removeAttribute(MARK);
    const computed = getComputedStyle(node);
    let written = "";
    for (const name of computed) written += name + ":" + computed.getPropertyValue(name) + ";";
    copy.setAttribute("style", written);
    for (const child of node.childNodes) {
      const each = styled(child);
      if (each !== null) copy.appendChild(each);
    }
    return copy;
  };

  // The ground drawn behind an element: the nearest color behind it that is not clear, else white.
  const groundOf = (element) => {
    for (let at = element; at instanceof Element; at = at.parentElement) {
      const color = getComputedStyle(at).backgroundColor;
      if (color !== "transparent" && !/rgba\\([^)]*,\\s*0\\)$/.test(color)) return color;
    }
    return "#ffffff";
  };

  // A picture of an element as the page draws it, a base64 JPEG, of an element drawing a box.
  const cropOf = async (element) => {
    const rect = element.getBoundingClientRect();
    const width = Math.ceil(rect.width);
    const height = Math.ceil(rect.height);
    const copy = styled(element);
    if (copy === null) return undefined;
    copy.style.setProperty("margin", "0");
    copy.style.setProperty("position", "static");
    copy.style.setProperty("transform", "none");
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '"><foreignObject width="100%" height="100%">' + new XMLSerializer().serializeToString(copy) + "</foreignObject></svg>";
    const picture = new Image();
    picture.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    await picture.decode();
    const scale = Math.min(devicePixelRatio || 1, CROP_SIDE / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (context === null) return undefined;
    context.fillStyle = groundOf(element);
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", 0.85);
    const crop = data.slice(data.indexOf(",") + 1);
    return crop.length > 0 && crop.length <= MAX_CROP ? crop : undefined;
  };

  const boxOf = (rect) => ({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });

  const find = (path) => {
    try {
      return path === "" ? null : document.querySelector(path);
    } catch {
      return null;
    }
  };

  const told = { marks: [], said: "[]", selected: "", queued: false, settle: undefined, over: null, at: null };

  // The words a thread quotes, found in its element's text as one string, as a range; none where they stand there no more.
  // Note that both are read with each run of whitespace as one space, because a selection's words are the page as drawn, its source's line breaks and indents run together, and a quote cut to its bound ends in an ellipsis the page never held.
  const wordsIn = (element, words) => {
    const sought = flat(words).replace(/…$/u, "");
    if (sought === "") return null;
    const at = [];
    let text = "";
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      for (let offset = 0; offset < node.data.length; offset += 1) {
        const spaced = /\\s/u.test(node.data[offset]);
        if (spaced && (text === "" || text.endsWith(" "))) continue;
        text += spaced ? " " : node.data[offset];
        at.push({ node, offset });
      }
    }
    const from = text.indexOf(sought);
    if (from < 0) return null;
    const last = at[from + sought.length - 1];
    const range = document.createRange();
    range.setStart(at[from].node, at[from].offset);
    range.setEnd(last.node, last.offset + 1);
    return range;
  };

  // Note that a tint asked for anew is cleared and set on the next frame, because WebKit on a phone paints no tint set while a sheet covered the page, nor the same tint set again, until a press lands; a tint moved by a scroll is set at once, so it never flickers.
  const tint = (anew = false) => {
    if (!painted) return;
    if (anew) {
      CSS.highlights.delete(WORDS);
      // Note that the words are found again on the next frame, so a page drawn anew meanwhile is tinted as it then stands.
      return (typeof requestAnimationFrame === "function" ? requestAnimationFrame : setTimeout)(() => tint());
    }
    style();
    const ranges = told.marks.flatMap((each) => {
      const element = typeof each.words === "string" ? find(each.path) : null;
      const range = element === null ? null : wordsIn(element, each.words);
      return range === null ? [] : [range];
    });
    CSS.highlights.set(WORDS, new Highlight(...ranges));
  };

  // The block holding the words a range takes: the nearest one around every text it takes more than spaces of, so a triple-click's selection, which runs on to the start of the next block, stands on its own block rather than the list or the section around both.
  const holderOf = (range) => {
    const around = range.commonAncestorContainer;
    let first = null;
    let last = null;
    const walker = document.createTreeWalker(around, NodeFilter.SHOW_TEXT);
    for (let node = around.nodeType === Node.TEXT_NODE ? around : walker.nextNode(); node !== null; node = walker.nextNode()) {
      const from = node === range.startContainer ? range.startOffset : 0;
      const to = node === range.endContainer ? range.endOffset : node.data.length;
      if (!range.intersectsNode(node) || node.data.slice(from, to).trim() === "") continue;
      first ??= node;
      last = node;
    }
    let element = around instanceof Element ? around : around.parentElement;
    if (first !== null) {
      const taken = document.createRange();
      taken.setStart(first, 0);
      taken.setEnd(last, last.data.length);
      element = taken.commonAncestorContainer instanceof Element ? taken.commonAncestorContainer : taken.commonAncestorContainer.parentElement;
    }
    // Note that words inside a run of bold or a link stand on the box they are read in, as an element picked with the pointer does, and never on one drawing no box of its own, which has nowhere to pin; an inline block draws its own.
    const unboxed = (each) => {
      const display = getComputedStyle(each).display;
      return display === "inline" || display === "contents";
    };
    while (element !== null && element !== document.body && element.parentElement !== null && unboxed(element)) element = element.parentElement;
    return element;
  };

  // The words selected, as an element picked whose quote they are: none where none are, or they stand in a field.
  const selected = () => {
    const selection = getSelection();
    if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return null;
    const words = cut(String(selection).trim(), MAX_QUOTE);
    const range = selection.getRangeAt(0);
    const element = holderOf(range);
    if (words === "" || element === null || element.closest("input, textarea, select, [contenteditable]") !== null) return null;
    return { path: pathOf(element), quote: words, section: sectionOf(element), box: boxOf(range.getBoundingClientRect()), words: true };
  };

  // What the panel holds of the page told again where it moved: each element marked, and the words selected.
  const tell = () => {
    told.queued = false;
    // Note that an element marked for each of several threads' words is said once.
    const marks = [...new Set(told.marks.map(({ path }) => path))].map((path) => {
      const element = find(path);
      return { path, box: element === null ? null : boxOf(element.getBoundingClientRect()) };
    });
    const said = JSON.stringify(marks);
    if (said !== told.said) {
      told.said = said;
      post({ marks });
      tint();
    }
    if (told.selected !== "" && told.selected !== "null") tellSelected();
  };

  const tellSelected = () => {
    const now = selected();
    const said = JSON.stringify(now);
    if (said === told.selected) return;
    told.selected = said;
    post({ selected: now });
  };

  const moved = () => {
    if (told.queued) return;
    told.queued = true;
    (typeof requestAnimationFrame === "function" ? requestAnimationFrame : setTimeout)(tell);
  };

  addEventListener("scroll", moved, true);
  addEventListener("resize", moved);
  new MutationObserver(moved).observe(document, { childList: true, subtree: true, characterData: true, attributes: true });

  // Note that words are offered as a press or a key lets them go, a finger's once they rest, and taken away at once.
  addEventListener("pointerup", () => setTimeout(tellSelected, 0), true);
  addEventListener("keyup", tellSelected, true);
  document.addEventListener("selectionchange", () => {
    clearTimeout(told.settle);
    if (getSelection()?.isCollapsed !== false) tellSelected();
    else told.settle = setTimeout(tellSelected, 300);
  });

  // The element marked that the pointer is over, the innermost, said as it changes; none while picking, which outlines what it is over instead.
  const tellOver = (element) => {
    let over = null;
    for (const { path } of pick.on || element === null ? [] : told.marks) {
      const marked = find(path);
      if (marked !== null && marked.contains(element) && (over === null || over.element.contains(marked))) over = { path, element: marked };
    }
    const path = over === null ? null : over.path;
    if (path === told.over) return;
    told.over = path;
    post({ over: path });
  };

  addEventListener("pointerover", (event) => {
    if (pick.on) mark("hovered", target(event));
    told.at = target(event);
    tellOver(told.at);
  }, true);
  // Note that the pointer leaving the page for the window around it is over nothing marked.
  addEventListener("pointerout", (event) => {
    if (event.relatedTarget !== null) return;
    told.at = null;
    tellOver(null);
  }, true);

  for (const name of PRESSES) {
    addEventListener(name, (event) => {
      if (!pick.on) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const element = target(event);
      if (name !== "click" || element === null) return;
      stop();
      const rect = element.getBoundingClientRect();
      const picked = { path: pathOf(element), quote: quoteOf(element), section: sectionOf(element), box: boxOf(rect) };
      // Note that an element drawing no box has nothing to crop, and a part of a drawing paints nothing outside its drawing, so each goes at once, with no crop rather than a blank one.
      if (rect.width < 1 || rect.height < 1 || (element instanceof SVGElement && !(element instanceof SVGSVGElement))) return post({ picked });
      // Note that a crop not drawn within a second is left out, so the comment's card never waits on it longer.
      let timer;
      const late = new Promise((resolve) => { timer = setTimeout(() => resolve(undefined), 1000); });
      Promise.race([cropOf(element), late]).catch(() => undefined).then((crop) => {
        clearTimeout(timer);
        post({ picked: crop === undefined ? picked : Object.assign({ crop }, picked) });
      });
    }, true);
  }

  // Note that a press the pick took for itself stops before this, and one that selected words is a selection's.
  addEventListener("click", () => {
    if (getSelection()?.isCollapsed !== false) post({ pressed: true });
  }, true);

  // Whether a point stands on the words a range takes, as drawn, or within a finger's slop of them.
  const onWords = (range, x, y) => [...range.getClientRects()].some((rect) => x >= rect.left - SLOP && x <= rect.right + SLOP && y >= rect.top - SLOP && y <= rect.bottom + SLOP);

  // The element marked that a press let go on, the innermost, by its path: on the words a thread quotes where it quotes words, as they are tinted, and anywhere in it where a thread is on it whole; none where none is, or while picking.
  const openedBy = (element, event) => {
    let opened = null;
    for (const each of pick.on || element === null ? [] : told.marks) {
      const marked = find(each.path);
      if (marked === null || !marked.contains(element) || (opened !== null && !opened.element.contains(marked))) continue;
      const range = typeof each.words === "string" ? wordsIn(marked, each.words) : null;
      if (typeof each.words === "string" && (range === null || !onWords(range, event.clientX, event.clientY))) continue;
      opened = { path: each.path, element: marked };
    }
    return opened === null ? null : opened.path;
  };

  // Note that the element marked is told as a press lets go rather than on its click, because WebKit on a phone clicks no element that listens for none itself, and a finger that scrolls or selects lets go of nothing, its press canceled; one on a link is the link's, and follows it.
  addEventListener("pointerup", (event) => {
    const element = target(event);
    if (element === null || element.closest("a[href]") !== null || getSelection()?.isCollapsed === false) return;
    const opened = openedBy(element, event);
    if (opened !== null) post({ opened });
  }, true);

  addEventListener("keydown", (event) => {
    if (!pick.on || event.key !== "Escape") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    stop();
    post({ stopped: true });
  }, true);

  addEventListener("message", (event) => {
    const ask = event.data;
    if (event.source !== parent || ask === null || typeof ask !== "object" || ask.type !== TYPE) return;
    // Note that a pick under way is over nothing marked, so the element the pointer stays on is told again once it ends.
    if (ask.act === ${JSON.stringify(PAGE_PICK_ACT.START)}) {
      pick.on = true;
      tellOver(null);
    }
    else if (ask.act === ${JSON.stringify(PAGE_PICK_ACT.STOP)}) stop();
    else if (ask.act === ${JSON.stringify(PAGE_PICK_ACT.UNSELECT)}) getSelection()?.removeAllRanges();
    else if (ask.act === ${JSON.stringify(PAGE_PICK_ACT.MARK)} && Array.isArray(ask.marks)) {
      told.marks = ask.marks.filter((each) => each !== null && typeof each === "object" && typeof each.path === "string");
      told.said = "";
      tell();
      tint(true);
      // Note that an element newly marked under a pointer resting on it is told, as one the pointer arrives on is.
      tellOver(told.at);
    } else if (ask.act === ${JSON.stringify(PAGE_PICK_ACT.SHOW)} && typeof ask.path === "string") {
      const element = find(ask.path);
      mark("shown", element);
      element?.scrollIntoView({ block: "nearest", inline: "nearest" });
    } else if (ask.act === ${JSON.stringify(PAGE_PICK_ACT.HINT)} && typeof ask.path === "string") {
      mark("hinted", find(ask.path));
    }
  });
})();`;
