import { DIAGRAM_WORDS, diagramAlt } from "@repo/features/mermaid-diagram";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  Button,
  CARD_CORNER,
  CARD_ELEMENT,
  CARD_PADDING,
  Card,
  ErrorState,
  ExpandIcon,
  IconButton,
  IMAGE_OPENING,
  PictureTile,
  PortalFence,
  Tooltip,
} from "@repo/ui";
import { DIAGRAM_DRAWING } from "@repo/ui/diagram-contract";
import { type ReactNode, useContext, useLayoutEffect, useRef, useState } from "react";
import { DIAGRAM_REFUSED_LINE } from "./bundle-loader.js";
import { coarsePointerNow, useCoarsePointer } from "./coarse-pointer.js";
import type { EditorDiagram } from "./description-editor/contract.js";
import { useAppearance, useDrawing } from "./diagram-drawing.js";
import { failureShown } from "./failure-report.js";
import { SHELL_ROOM } from "./shell-room.js";
import { ShellRoomContext } from "./stage-room.js";
import { AttachmentViewer } from "./tasks/attachment-viewer.js";
import { useDescriptionPicturesDoor } from "./tasks/description-pictures.js";

const DIAGRAM_FILE = "Diagram.svg";

const EXPAND_LABEL = "Expand";

const HEAD_CLASS =
  "description-diagram-head mb-control-gap flex items-center justify-between text-caption-inline font-ui-semibold text-muted-foreground";

const NARROW_ROOM = '[data-room="narrow"]';

function opensOverEdits(element: Element): boolean {
  return coarsePointerNow() || element.closest(NARROW_ROOM) !== null;
}

function DiagramPicture({ url, alt }: { url: string; alt: string }): React.JSX.Element {
  return (
    <img
      className="description-diagram-picture mx-auto block h-auto max-w-full"
      src={url}
      alt={alt}
      decoding="async"
    />
  );
}

function RefusedLine({ onRetry }: { onRetry?: (() => void) | undefined }): React.JSX.Element {
  return (
    <ErrorState
      failure={failureShown({
        surface: FAILURE_SURFACE.DESCRIPTION_DIAGRAM,
        cause: FAILURE_CONDITION.REFUSED,
        refused: true,
      })}
      onRetry={onRetry}
    >
      {DIAGRAM_REFUSED_LINE}
    </ErrorState>
  );
}

function OpenDiagram({ url, onClose }: { url: string; onClose: () => void }): React.JSX.Element {
  return (
    <PortalFence>
      <AttachmentViewer
        files={[{ name: DIAGRAM_FILE, mediaType: "image/svg+xml", url }]}
        at={0}
        onAt={() => undefined}
        onClose={onClose}
        opening={IMAGE_OPENING.OWN_PIXELS}
      />
    </PortalFence>
  );
}

interface CodeShown {
  readonly showingCode: boolean;
  readonly onShowCode: (showing: boolean) => void;
}

function DiagramCard({
  code,
  source,
  shown,
  kept,
}: {
  code: string;
  source: ReactNode;
  shown: CodeShown;
  kept: boolean;
}): React.JSX.Element {
  const { drawing: drawingNow, retry } = useDrawing(code, useAppearance());
  const [expanded, setExpanded] = useState(false);
  const picture = drawingNow?.kind === DIAGRAM_DRAWING.DRAWN ? drawingNow.url : undefined;
  const alt = diagramAlt(code);
  const pictureShown = picture !== undefined && !shown.showingCode;
  const door = useDescriptionPicturesDoor();
  const pressEdits = kept || (door?.pressEdits ?? false);
  const coarse = useCoarsePointer();
  const room = useContext(ShellRoomContext);
  const pointerOpens = !pressEdits || coarse || room === SHELL_ROOM.NARROW;
  const outsideText = kept ? false : undefined;

  return (
    <Card
      as={CARD_ELEMENT.FIGURE}
      corner={CARD_CORNER.CONTROL}
      padding={CARD_PADDING.NONE}
      className="description-diagram my-block-gap px-card-compact py-list-inset"
      aria-busy={drawingNow === undefined}
    >
      <div className={HEAD_CLASS} contentEditable={outsideText}>
        <span>{DIAGRAM_WORDS.HEAD}</span>
        {picture === undefined ? null : (
          <span className="flex items-center gap-tight-gap">
            <Button onClick={() => shown.onShowCode(!shown.showingCode)}>
              {shown.showingCode ? DIAGRAM_WORDS.SHOW_DIAGRAM : DIAGRAM_WORDS.SHOW_CODE}
            </Button>
            {pictureShown ? (
              <Tooltip label={EXPAND_LABEL} fixedCopy>
                <IconButton
                  icon={<ExpandIcon />}
                  label={EXPAND_LABEL}
                  onClick={() => setExpanded(true)}
                />
              </Tooltip>
            ) : null}
          </span>
        )}
      </div>
      {drawingNow?.kind === DIAGRAM_DRAWING.REFUSED ? <RefusedLine onRetry={retry} /> : null}
      {pictureShown ? (
        <div className="flex min-w-0 justify-center" contentEditable={outsideText}>
          <PictureTile
            name={alt}
            pointerOpens={pointerOpens}
            onOpen={(event) => {
              const keyed = event.detail === 0;

              if (!keyed && pressEdits && !opensOverEdits(event.currentTarget)) return;
              event.stopPropagation();
              setExpanded(true);
            }}
          >
            <DiagramPicture url={picture} alt={alt} />
          </PictureTile>
        </div>
      ) : null}
      {kept ? <div hidden={pictureShown}>{source}</div> : pictureShown ? null : source}
      {expanded && picture !== undefined ? (
        <OpenDiagram url={picture} onClose={() => setExpanded(false)} />
      ) : null}
    </Card>
  );
}

export function DescriptionDiagram({
  code,
  source,
}: {
  code: string;
  source: ReactNode;
}): React.JSX.Element {
  const [showingCode, setShowingCode] = useState(false);

  return (
    <DiagramCard
      code={code}
      source={source}
      shown={{ showingCode, onShowCode: setShowingCode }}
      kept={false}
    />
  );
}

function LaidElement({ element }: { element: HTMLElement }): React.JSX.Element {
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    slot.current?.append(element);
  }, [element]);

  return <div ref={slot} />;
}

export function EditorDiagramCard({ diagram }: { diagram: EditorDiagram }): React.JSX.Element {
  return (
    <DiagramCard
      code={diagram.code}
      source={<LaidElement element={diagram.source} />}
      shown={{ showingCode: diagram.showingCode, onShowCode: diagram.showCode }}
      kept
    />
  );
}
