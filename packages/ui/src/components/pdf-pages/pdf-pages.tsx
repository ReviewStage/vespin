import {
  getDocument,
  type PDFDocumentProxy,
  type PDFPageProxy,
  PDFWorker,
  type RenderTask,
  TextLayer,
} from "pdfjs-dist";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { cssCustomProperties } from "../../css.js";
import { useNearView } from "../../near-view.js";
import { PdfPagesSkeleton } from "./pdf-pages-skeleton.js";
import { PdfColumn, PdfSheet } from "./pdf-sheet.js";

const OPENED = {
  OPENING: "opening",
  OPEN: "open",
  REFUSED: "refused",
} as const;

type Opened =
  | { readonly kind: typeof OPENED.OPENING }
  | {
      readonly kind: typeof OPENED.OPEN;
      readonly document: PDFDocumentProxy;
      readonly ratio: number;
    }
  | { readonly kind: typeof OPENED.REFUSED };

const OPENING: Opened = { kind: OPENED.OPENING };

function bytesOf(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

function ratioOf(page: PDFPageProxy): number {
  const box = page.getViewport({ scale: 1 });

  return box.width / box.height;
}

function emptied(holder: HTMLElement): void {
  for (const canvas of holder.querySelectorAll("canvas")) {
    canvas.width = 0;
    canvas.height = 0;
  }

  holder.replaceChildren();
}

function useWidth(element: HTMLElement | null): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (element === null) return undefined;

    const observer = new ResizeObserver((entries) => {
      const entry = entries.at(-1);

      if (entry !== undefined) setWidth(Math.round(entry.contentRect.width));
    });

    observer.observe(element);

    return () => observer.disconnect();
  }, [element]);

  return width;
}

function PdfPage({
  document: pdf,
  number,
  ratio,
}: {
  document: PDFDocumentProxy;
  number: number;
  ratio: number;
}): React.JSX.Element {
  const [placeNear, view] = useNearView();
  const [sheet, setSheet] = useState<HTMLElement | null>(null);
  const [canvasHolder, setCanvasHolder] = useState<HTMLDivElement | null>(null);
  const [textHolder, setTextHolder] = useState<HTMLDivElement | null>(null);
  const [pageRatio, setPageRatio] = useState(ratio);
  const [scale, setScale] = useState(1);
  const width = useWidth(sheet);

  const place = useCallback(
    (element: HTMLElement | null) => {
      placeNear(element);
      setSheet(element);
    },
    [placeNear],
  );

  useEffect(() => {
    if (!view.near || canvasHolder === null || textHolder === null || width === 0) {
      return undefined;
    }

    let left = false;
    let render: RenderTask | undefined;
    let words: TextLayer | undefined;

    const draw = async () => {
      const page = await pdf.getPage(number);

      if (left) return;
      setPageRatio(ratioOf(page));
      const fitted = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
      const pixels = window.devicePixelRatio || 1;
      const canvas = document.createElement("canvas");
      canvas.className = "ui-pdf-canvas";
      canvas.width = Math.floor(fitted.width * pixels);
      canvas.height = Math.floor(fitted.height * pixels);
      render = page.render({
        canvas,
        viewport: fitted,
        transform: pixels === 1 ? undefined : [pixels, 0, 0, pixels, 0, 0],
      });
      await render.promise;

      if (left) return;
      emptied(canvasHolder);
      canvasHolder.append(canvas);
      setScale(fitted.scale * fitted.userUnit);
      const layer = document.createElement("div");
      layer.className = "ui-pdf-text";
      words = new TextLayer({
        textContentSource: page.streamTextContent(),
        container: layer,
        viewport: fitted,
      });
      await words.render();

      if (left) return;
      const end = document.createElement("div");
      end.className = "ui-pdf-text-end";
      layer.append(end);
      textHolder.replaceChildren(layer);
    };

    draw().catch(() => undefined);

    return () => {
      left = true;
      render?.cancel();
      words?.cancel();
    };
  }, [view.near, canvasHolder, textHolder, width, pdf, number]);

  useEffect(() => {
    if (textHolder === null) return undefined;
    const start = () => textHolder.setAttribute("data-selecting", "true");
    const stop = () => textHolder.removeAttribute("data-selecting");
    textHolder.addEventListener("pointerdown", start);
    document.addEventListener("pointerup", stop);

    return () => {
      textHolder.removeEventListener("pointerdown", start);
      document.removeEventListener("pointerup", stop);
    };
  }, [textHolder]);

  useEffect(() => {
    if (view.near || canvasHolder === null || textHolder === null) return;
    emptied(canvasHolder);
    textHolder.replaceChildren();
  }, [view.near, canvasHolder, textHolder]);

  return (
    <PdfSheet ratio={pageRatio} sheetRef={place} label={`Page ${String(number)}`}>
      <div ref={setCanvasHolder} className="ui-pdf-pixels" />
      <div
        ref={setTextHolder}
        className="ui-pdf-words"
        style={cssCustomProperties({ "--total-scale-factor": String(scale) })}
      />
    </PdfSheet>
  );
}

export interface PdfPagesProps {
  readonly base64: string;
  readonly label: string;
  readonly worker: Worker;
  readonly refused: ReactNode;
}

export function PdfPages({ base64, label, worker, refused }: PdfPagesProps): React.JSX.Element {
  const [opened, setOpened] = useState<Opened>(OPENING);

  useEffect(() => {
    let left = false;
    let task: ReturnType<typeof getDocument> | undefined;

    const opening = (async () => {
      task = getDocument({
        data: bytesOf(base64),
        worker: PDFWorker.create({ port: worker }),
        useSystemFonts: true,
      });
      const document = await task.promise;
      const first = await document.getPage(1);

      if (!left) setOpened({ kind: OPENED.OPEN, document, ratio: ratioOf(first) });
    })();

    opening.catch(() => {
      if (!left) setOpened({ kind: OPENED.REFUSED });
    });

    return () => {
      left = true;
      setOpened(OPENING);
      void task?.destroy();
    };
  }, [base64, worker]);

  if (opened.kind === OPENED.REFUSED) return <>{refused}</>;

  if (opened.kind === OPENED.OPENING) return <PdfPagesSkeleton label={label} />;

  return (
    <PdfColumn label={label}>
      {Array.from({ length: opened.document.numPages }, (_, at) => (
        <PdfPage key={at} document={opened.document} number={at + 1} ratio={opened.ratio} />
      ))}
    </PdfColumn>
  );
}
