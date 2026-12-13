import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { cssCustomProperties } from "../../css.js";
import { SendIcon, Trash2Icon, Undo2Icon, XIcon } from "../../icons/icons.js";
import {
  ANNOTATION_CORNER,
  type AnnotationBox,
  type AnnotationCorner,
  type AnnotationPoint,
  type AnnotationRect,
  boxFromDrag,
  clampPoint,
  compositeAnnotatedImage,
  movedBox,
  rectFromDrag,
  resizedBox,
} from "../../image-annotation.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { BUTTON_VARIANT, Button, IconButton } from "../button/button.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { ENTER_KEY_HINT, TEXT_AREA_SUBMIT, TextArea } from "../text-field/text-field.js";
import { Tooltip } from "../tooltip/hint.js";

const ANNOTATOR_LABEL = {
  STAGE: "Screenshot markup area",
  NOTE: "Note for annotated screenshot",
  NOTE_PLACEHOLDER: "Add a note",
  HINT: "Drag on the image to highlight an area",
  UNDO: "Undo last box",
  CLEAR: "Clear all boxes",
  REMOVE_BOX: "Remove box",
  RESIZE_CORNER: (corner: AnnotationCorner) => `Resize ${corner} corner`,
  CANCEL: "Cancel",
  SEND: "Send",
  SENDING: "Sending",
} as const;

const CORNERS: readonly AnnotationCorner[] = [
  ANNOTATION_CORNER.NW,
  ANNOTATION_CORNER.NE,
  ANNOTATION_CORNER.SW,
  ANNOTATION_CORNER.SE,
];

const DRAG_KIND = {
  DRAW: "draw",
  MOVE: "move",
  RESIZE: "resize",
} as const;

type DragAction =
  | {
      readonly kind: typeof DRAG_KIND.DRAW;
      readonly pointerId: number;
      readonly start: AnnotationPoint;
      readonly current: AnnotationPoint;
    }
  | {
      readonly kind: typeof DRAG_KIND.MOVE;
      readonly pointerId: number;
      readonly id: string;
      readonly origin: AnnotationBox;
      readonly start: AnnotationPoint;
    }
  | {
      readonly kind: typeof DRAG_KIND.RESIZE;
      readonly pointerId: number;
      readonly id: string;
      readonly corner: AnnotationCorner;
    };

interface NaturalSize {
  readonly width: number;
  readonly height: number;
}

export interface AnnotatedImageResult {
  readonly blob: Blob;
  readonly note: string;
  readonly boxes: readonly AnnotationBox[];
}

export interface ImageAnnotatorProps {
  readonly src: string;
  readonly alt: string;
  readonly sending?: boolean | undefined;
  readonly maxNoteLength?: number | undefined;
  readonly initialBoxes?: readonly AnnotationBox[] | undefined;
  readonly initialNote?: string | undefined;
  readonly onSend: (result: AnnotatedImageResult) => void | Promise<void>;
  readonly onCancel?: (() => void) | undefined;
}

function pointInStage(stage: HTMLElement, clientX: number, clientY: number): AnnotationPoint {
  const rect = stage.getBoundingClientRect();

  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };

  return clampPoint({
    x: (clientX - rect.left) / rect.width,
    y: (clientY - rect.top) / rect.height,
  });
}

function rectStyle(rect: AnnotationRect): React.CSSProperties {
  return {
    left: `${String(rect.x * 100)}%`,
    top: `${String(rect.y * 100)}%`,
    width: `${String(rect.width * 100)}%`,
    height: `${String(rect.height * 100)}%`,
  };
}

function boxCountLabel(count: number): string {
  return count === 1 ? "1 box" : `${String(count)} boxes`;
}

interface AccentColors {
  readonly stroke: string;
  readonly badgeText: string;
}

function accentColorsOf(element: HTMLElement | null): AccentColors {
  if (element === null) return { stroke: "currentColor", badgeText: "Canvas" };
  const computed = getComputedStyle(element);
  const stroke = computed.borderTopColor || "currentColor";
  const badgeText = computed.color || "Canvas";

  return { stroke, badgeText };
}

function AnnotationBoxView({
  box,
  index,
  numbered,
  selected,
  onSelect,
  onStartMove,
  onStartResize,
  onRemove,
}: {
  readonly box: AnnotationBox;
  readonly index: number;
  readonly numbered: boolean;
  readonly selected: boolean;
  readonly onSelect: (id: string) => void;
  readonly onStartMove: (event: React.PointerEvent, box: AnnotationBox) => void;
  readonly onStartResize: (
    event: React.PointerEvent,
    box: AnnotationBox,
    corner: AnnotationCorner,
  ) => void;
  readonly onRemove: (id: string) => void;
}): React.JSX.Element {
  return (
    <section
      className="ui-image-annotator-box"
      style={rectStyle(box)}
      data-selected={selected ? "true" : undefined}
      aria-label={`Box ${String(index + 1)}`}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.stopPropagation();
        onSelect(box.id);
        onStartMove(event, box);
      }}
    >
      {numbered ? (
        <span className="ui-image-annotator-badge" aria-hidden="true">
          {index + 1}
        </span>
      ) : null}
      {selected ? (
        <>
          {CORNERS.map((corner) => (
            <button
              key={corner}
              type="button"
              className="ui-image-annotator-handle"
              data-corner={corner}
              aria-label={ANNOTATOR_LABEL.RESIZE_CORNER(corner)}
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.stopPropagation();
                onStartResize(event, box, corner);
              }}
            />
          ))}
          <button
            type="button"
            className="ui-image-annotator-remove"
            aria-label={ANNOTATOR_LABEL.REMOVE_BOX}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onRemove(box.id);
            }}
          >
            <XIcon size={12} aria-hidden="true" />
          </button>
        </>
      ) : null}
    </section>
  );
}

export function ImageAnnotator({
  src,
  alt,
  sending = false,
  maxNoteLength,
  initialBoxes = [],
  initialNote = "",
  onSend,
  onCancel,
}: ImageAnnotatorProps): React.JSX.Element {
  const stageRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const nextId = useRef(initialBoxes.length + 1);
  const dragRef = useRef<DragAction | undefined>(undefined);

  const [boxes, setBoxes] = useState<readonly AnnotationBox[]>(initialBoxes);
  const [selectedId, setSelectedId] = useState<string | undefined>(initialBoxes[0]?.id);
  const [draft, setDraft] = useState<AnnotationRect | undefined>(undefined);
  const [note, setNote] = useState(initialNote);
  const [natural, setNatural] = useState<NaturalSize | undefined>(undefined);
  const [compositing, setCompositing] = useState(false);

  useLayoutEffect(() => {
    const element = imageRef.current;

    if (element === null || !element.complete || element.naturalWidth === 0) return;
    setNatural({ width: element.naturalWidth, height: element.naturalHeight });
  }, [src]);

  const busy = sending || compositing;
  const canSend = !busy && (boxes.length > 0 || note.trim() !== "");
  const activeSelectedId = boxes.some((box) => box.id === selectedId) ? selectedId : undefined;

  const removeBox = useCallback((id: string) => {
    setBoxes((was) => was.filter((box) => box.id !== id));
    setSelectedId((was) => (was === id ? undefined : was));
  }, []);

  const undoLast = useCallback(() => {
    setBoxes((was) => (was.length === 0 ? was : was.slice(0, -1)));
  }, []);

  const clearAll = useCallback(() => {
    setBoxes([]);
    setSelectedId(undefined);
    setDraft(undefined);
  }, []);

  const startDraw = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || busy || stageRef.current === null) return;
    const start = pointInStage(stageRef.current, event.clientX, event.clientY);
    dragRef.current = { kind: DRAG_KIND.DRAW, pointerId: event.pointerId, start, current: start };
    setSelectedId(undefined);
    setDraft(undefined);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const startMove = (event: React.PointerEvent, box: AnnotationBox) => {
    if (busy || stageRef.current === null) return;
    const start = pointInStage(stageRef.current, event.clientX, event.clientY);
    dragRef.current = {
      kind: DRAG_KIND.MOVE,
      pointerId: event.pointerId,
      id: box.id,
      origin: box,
      start,
    };
    stageRef.current.setPointerCapture?.(event.pointerId);
  };

  const startResize = (event: React.PointerEvent, box: AnnotationBox, corner: AnnotationCorner) => {
    if (busy || stageRef.current === null) return;
    dragRef.current = { kind: DRAG_KIND.RESIZE, pointerId: event.pointerId, id: box.id, corner };
    stageRef.current.setPointerCapture?.(event.pointerId);
  };

  const onStagePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const active = dragRef.current;

    if (active === undefined || active.pointerId !== event.pointerId || stageRef.current === null) {
      return;
    }

    const point = pointInStage(stageRef.current, event.clientX, event.clientY);

    switch (active.kind) {
      case DRAG_KIND.DRAW: {
        dragRef.current = { ...active, current: point };
        setDraft(rectFromDrag(active.start, point));

        return;
      }

      case DRAG_KIND.MOVE: {
        const dx = point.x - active.start.x;
        const dy = point.y - active.start.y;
        const next = movedBox(active.origin, dx, dy);
        setBoxes((was) => was.map((box) => (box.id === active.id ? next : box)));

        return;
      }

      case DRAG_KIND.RESIZE: {
        setBoxes((was) =>
          was.map((box) => (box.id === active.id ? resizedBox(box, active.corner, point) : box)),
        );

        return;
      }

      default: {
        const unexpected: never = active;

        throw new Error(`Unknown drag action: ${String(unexpected)}`);
      }
    }
  };

  const finishDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const active = dragRef.current;

    if (active === undefined || active.pointerId !== event.pointerId) return;
    dragRef.current = undefined;

    if (active.kind !== DRAG_KIND.DRAW) return;
    setDraft(undefined);
    const id = `box-${String(nextId.current)}`;
    const created = boxFromDrag(active.start, active.current, id);

    if (created === undefined) return;
    nextId.current += 1;
    setBoxes((was) => [...was, created]);
    setSelectedId(created.id);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const inField =
      event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement;

    if (event.key === "Escape" && onCancel !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      onCancel();

      return;
    }

    if (inField) return;

    if ((event.key === "Backspace" || event.key === "Delete") && activeSelectedId !== undefined) {
      event.preventDefault();
      removeBox(activeSelectedId);

      return;
    }

    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z" && !event.shiftKey) {
      event.preventDefault();
      undoLast();
    }
  };

  const send = async () => {
    if (!canSend || imageRef.current === null) return;
    setCompositing(true);

    try {
      const { stroke, badgeText } = accentColorsOf(stageRef.current);
      const blob = await compositeAnnotatedImage(imageRef.current, boxes, stroke, badgeText);

      if (blob === undefined) return;
      await onSend({ blob, note: note.trim(), boxes });
    } finally {
      setCompositing(false);
    }
  };

  const stageStyle =
    natural === undefined
      ? undefined
      : cssCustomProperties({
          "--ui-annotator-natural-width": natural.width,
          "--ui-annotator-natural-height": natural.height,
        });

  return (
    <div
      className="ui-image-annotator"
      role="application"
      aria-label={ANNOTATOR_LABEL.STAGE}
      onKeyDown={onKeyDown}
    >
      <div className="ui-image-annotator-canvas">
        <section
          ref={stageRef}
          className="ui-image-annotator-stage"
          style={stageStyle}
          aria-label={ANNOTATOR_LABEL.STAGE}
          onPointerDown={startDraw}
          onPointerMove={onStagePointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
        >
          <img
            ref={imageRef}
            className="ui-image-annotator-image"
            src={src}
            alt={alt}
            draggable={false}
            onLoad={(event) =>
              setNatural({
                width: event.currentTarget.naturalWidth,
                height: event.currentTarget.naturalHeight,
              })
            }
          />
          {boxes.map((box, index) => (
            <AnnotationBoxView
              key={box.id}
              box={box}
              index={index}
              numbered={boxes.length > 1}
              selected={box.id === activeSelectedId}
              onSelect={setSelectedId}
              onStartMove={startMove}
              onStartResize={startResize}
              onRemove={removeBox}
            />
          ))}
          {draft === undefined ? null : (
            <div className="ui-image-annotator-draft" style={rectStyle(draft)} aria-hidden="true" />
          )}
        </section>
      </div>
      <div className="ui-image-annotator-bar">
        <div className="ui-image-annotator-meta">
          {boxes.length === 0 ? (
            <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              {ANNOTATOR_LABEL.HINT}
            </Text>
          ) : (
            <>
              <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                {boxCountLabel(boxes.length)}
              </Text>
              <Tooltip label={ANNOTATOR_LABEL.UNDO}>
                <IconButton
                  icon={<Undo2Icon aria-hidden="true" />}
                  label={ANNOTATOR_LABEL.UNDO}
                  onClick={undoLast}
                  disabled={busy}
                />
              </Tooltip>
              <Tooltip label={ANNOTATOR_LABEL.CLEAR}>
                <IconButton
                  icon={<Trash2Icon aria-hidden="true" />}
                  label={ANNOTATOR_LABEL.CLEAR}
                  onClick={clearAll}
                  disabled={busy}
                />
              </Tooltip>
            </>
          )}
        </div>
        <div className="ui-image-annotator-field">
          <ReplayPrivate>
            <TextArea
              label={ANNOTATOR_LABEL.NOTE}
              placeholder={ANNOTATOR_LABEL.NOTE_PLACEHOLDER}
              value={note}
              onChange={setNote}
              maxLength={maxNoteLength}
              rows={1}
              grow
              submitKey={TEXT_AREA_SUBMIT.ENTER}
              enterKeyHint={ENTER_KEY_HINT.SEND}
              busy={busy}
              onSubmit={() => {
                void send();
              }}
              onEscape={onCancel}
            />
          </ReplayPrivate>
        </div>
        <div className="ui-image-annotator-meta">
          {onCancel === undefined ? null : (
            <Button onClick={onCancel} disabled={busy}>
              {ANNOTATOR_LABEL.CANCEL}
            </Button>
          )}
          <Button
            variant={BUTTON_VARIANT.PRIMARY}
            icon={<SendIcon aria-hidden="true" />}
            onClick={() => {
              void send();
            }}
            disabled={!canSend}
            busy={busy}
            busyLabel={ANNOTATOR_LABEL.SENDING}
          >
            {ANNOTATOR_LABEL.SEND}
          </Button>
        </div>
      </div>
    </div>
  );
}
