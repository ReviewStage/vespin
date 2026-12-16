import {
  type FrameBox,
  PAGE_PICK_ACT,
  PAGE_PICK_TYPE,
  type PagePickAsk,
  pagePickAnswerSchema,
} from "@repo/features/page-pick";
import {
  PAGE_FIT,
  PAGE_FIT_PENDING,
  type PageFit,
  pageFitAfter,
  pageSizeSchema,
} from "@repo/features/page-size";
import type { PagePlace } from "@repo/features/page-wire";
import { replyOf } from "@repo/features/reply-quote";
import { PAGE_EMBED_HEIGHT, PageEmbed, type PageEmbedHeight, usePressAway } from "@repo/ui";
import { Option, Schema } from "effect";
import { type ReactNode, type RefObject, useEffect, useReducer, useRef, useState } from "react";
import { appPlatform } from "../app-platform.js";
import { readKept, writeKept } from "../kept-storage.js";
import { FramePictures } from "./frame-pictures.js";
import { useFrameKeys } from "./page-keys.js";
import { useFrameLinks } from "./page-pane.js";
import { PAGE_SANDBOX } from "./page-sandbox.js";
import { PAGE_ROOM, usePageTheme } from "./page-theme.js";
import { pressPlace, ReplyPress, roomAround, useReplyDoor } from "./reply-to-selection.js";

const readSize = Schema.decodeUnknownOption(pageSizeSchema);

const KEPT_FITS = 500;

const keptFitSchema = Schema.Struct({
  page: Schema.String,
  version: Schema.Number,
  fit: Schema.Union([
    Schema.Struct({ kind: Schema.Literal(PAGE_FIT.CONTENT), height: Schema.Number }),
    Schema.Struct({ kind: Schema.Literal(PAGE_FIT.FILLS) }),
  ]),
});

const KEPT = {
  name: "app.shownPageFits",
  schema: Schema.fromJsonString(Schema.Array(keptFitSchema)),
} as const;

let fitted: Map<string, Map<number, PageFit>> | undefined;

function fittedNow(): Map<string, Map<number, PageFit>> {
  if (fitted !== undefined) return fitted;
  const known = new Map<string, Map<number, PageFit>>();

  for (const kept of readKept(KEPT.name, KEPT.schema, [])) {
    const versions = known.get(kept.page) ?? new Map<number, PageFit>();
    versions.set(kept.version, kept.fit);
    known.set(kept.page, versions);
  }

  fitted = known;

  return known;
}

function noteFit(
  pageId: string,
  version: number,
  fit: Exclude<PageFit, { kind: typeof PAGE_FIT.PENDING }>,
): void {
  const known = fittedNow();
  const was = known.get(pageId)?.get(version);

  if (
    was !== undefined &&
    was.kind === fit.kind &&
    (was.kind !== PAGE_FIT.CONTENT || fit.kind !== PAGE_FIT.CONTENT || was.height === fit.height)
  )
    return;
  const versions = known.get(pageId) ?? new Map<number, PageFit>();
  versions.delete(version);
  versions.set(version, fit);
  known.delete(pageId);
  known.set(pageId, versions);

  const entries = [...known].flatMap(([page, kept]) =>
    [...kept].flatMap(([at, each]) =>
      each.kind === PAGE_FIT.PENDING ? [] : [{ page, version: at, fit: each }],
    ),
  );

  writeKept(KEPT.name, KEPT.schema, entries.slice(-KEPT_FITS));
}

const readPick = Schema.decodeUnknownOption(pagePickAnswerSchema);

function embedHeight(fit: PageFit): PageEmbedHeight {
  if (fit.kind === PAGE_FIT.CONTENT) return { kind: PAGE_EMBED_HEIGHT.CONTENT, height: fit.height };

  if (fit.kind === PAGE_FIT.FILLS) return { kind: PAGE_EMBED_HEIGHT.FILL };

  return { kind: PAGE_EMBED_HEIGHT.STAND_IN };
}

function useFrameFit(
  frame: RefObject<HTMLIFrameElement | null>,
  pageId: string,
  version: number,
): PageFit {
  const [fit, setFit] = useState<PageFit>(
    () => fittedNow().get(pageId)?.get(version) ?? PAGE_FIT_PENDING,
  );

  useEffect(() => {
    if (fit.kind !== PAGE_FIT.PENDING) noteFit(pageId, version, fit);
  }, [fit, pageId, version]);
  useEffect(() => {
    const hear = (event: MessageEvent) => {
      const framed = frame.current;

      if (framed === null || framed.contentWindow === null || event.source !== framed.contentWindow)
        return;
      const size = readSize(event.data);

      if (Option.isNone(size)) return;
      const frameHeight = framed.getBoundingClientRect().height;
      setFit((last) => pageFitAfter(last, size.value.height, frameHeight));
    };

    window.addEventListener("message", hear);

    return () => window.removeEventListener("message", hear);
  }, [frame]);

  return fit;
}

interface FrameSelected {
  readonly quote: string;
  readonly box: FrameBox;
}

function unselect(frame: RefObject<HTMLIFrameElement | null>): void {
  const ask: PagePickAsk = { type: PAGE_PICK_TYPE, act: PAGE_PICK_ACT.UNSELECT };
  frame.current?.contentWindow?.postMessage(ask, "*");
}

function FrameReply({
  frame,
  onReply,
}: {
  frame: RefObject<HTMLIFrameElement | null>;
  onReply: (reply: string) => void;
}): ReactNode {
  const [selected, setSelected] = useState<FrameSelected | undefined>(undefined);
  const [, redraw] = useReducer((drawn: number) => drawn + 1, 0);
  const layer = useRef<HTMLDivElement>(null);
  const shown = selected !== undefined;

  const letGo = () => {
    setSelected(undefined);
    unselect(frame);
  };

  useEffect(() => {
    const element = frame.current;

    const hear = (event: MessageEvent) => {
      const framed = frame.current?.contentWindow;

      if (framed === null || framed === undefined) return;
      const said = readPick(event.data);

      if (Option.isNone(said)) return;
      const words = "selected" in said.value ? said.value.selected : undefined;

      if (event.source === framed && words !== undefined) {
        setSelected(words === null ? undefined : { quote: words.quote, box: words.box });
      } else if (event.source !== framed && (words != null || "pressed" in said.value)) {
        setSelected(undefined);
        unselect(frame);
      }
    };

    const loaded = () => setSelected(undefined);
    window.addEventListener("message", hear);
    element?.addEventListener("load", loaded);

    return () => {
      window.removeEventListener("message", hear);
      element?.removeEventListener("load", loaded);
    };
  }, [frame]);

  useEffect(() => {
    if (!shown) return undefined;
    const hiding = new MutationObserver(redraw);
    hiding.observe(document.body, { attributes: true, attributeFilter: ["hidden"], subtree: true });
    document.addEventListener("scroll", redraw, true);
    window.addEventListener("resize", redraw);

    return () => {
      hiding.disconnect();
      document.removeEventListener("scroll", redraw, true);
      window.removeEventListener("resize", redraw);
    };
  }, [shown]);

  usePressAway(layer, () => undefined, { onPressAway: shown ? letGo : undefined });

  const framed = frame.current;

  if (selected === undefined || framed === null || framed.closest("[hidden]") !== null) return null;
  const at = framed.getBoundingClientRect();
  const { box } = selected;

  return (
    <ReplyPress
      place={pressPlace(
        {
          left: at.left + box.left,
          top: at.top + box.top,
          right: at.left + box.right,
          bottom: at.top + box.bottom,
        },
        roomAround(framed),
      )}
      onReply={() => {
        letGo();
        onReply(replyOf(selected.quote));
      }}
      layer={layer}
    />
  );
}

function PageVersionFrame({
  pageId,
  version,
  title,
  src,
}: {
  pageId: string;
  version: number;
  title: string;
  src: string;
}): React.JSX.Element {
  const frame = useRef<HTMLIFrameElement>(null);
  useFrameKeys(frame);
  useFrameLinks(frame);
  usePageTheme(frame, PAGE_ROOM.WORDS);
  const fit = useFrameFit(frame, pageId, version);
  const replyDoor = useReplyDoor();

  return (
    <div className="my-block-gap">
      <PageEmbed
        frameRef={frame}
        height={embedHeight(fit)}
        frame={{ title, src, sandbox: PAGE_SANDBOX, lazy: true }}
      />
      {replyDoor === undefined ? null : <FrameReply frame={frame} onReply={replyDoor} />}
      <FramePictures frame={frame} />
    </div>
  );
}

export function ShownPage({
  place,
  pageId,
  version,
  title,
}: {
  place: PagePlace;
  pageId: string;
  version: number;
  title: string;
}): React.JSX.Element {
  const src = appPlatform().pageFrameUrl({ ...place, pageId, version });

  return <PageVersionFrame key={src} pageId={pageId} version={version} title={title} src={src} />;
}
