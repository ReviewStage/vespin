import { Fragment, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Box } from "../anchored-popover/popover-place.js";
import { dialogRoomOf, isDialogVeil } from "../dialog/dialog.js";

const DRAG_THRESHOLD_PX = 6;

const POINT_DOT_HALF_PX = 6;

export interface MediaRegionBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface MediaCommentRegion {
  readonly id: string;
  readonly region: MediaRegionBox;
  readonly open: boolean;
  readonly pointed: boolean;
  readonly dimmed?: boolean | undefined;
  readonly label: string;
  readonly pin: ReactNode;
}

interface PixelRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface DragState {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly currentX: number;
  readonly currentY: number;
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;

  return Math.min(1, Math.max(0, value));
}

function roundUnit(value: number): number {
  return Number(clampUnit(value).toFixed(4));
}

export function mediaContentRect(
  media: HTMLImageElement | HTMLVideoElement | null,
): PixelRect | undefined {
  if (media === null) return undefined;
  const rect = media.getBoundingClientRect();

  if (rect.width <= 0 || rect.height <= 0) return undefined;

  const naturalWidth = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;

  const naturalHeight = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;

  if (naturalWidth <= 0 || naturalHeight <= 0) {
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  }

  const naturalRatio = naturalWidth / naturalHeight;
  const boxRatio = rect.width / rect.height;

  if (Math.abs(naturalRatio - boxRatio) < 0.005) {
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  }

  if (naturalRatio > boxRatio) {
    const height = rect.width / naturalRatio;

    return {
      left: rect.left,
      top: rect.top + (rect.height - height) / 2,
      width: rect.width,
      height,
    };
  }

  const width = rect.height * naturalRatio;

  return {
    left: rect.left + (rect.width - width) / 2,
    top: rect.top,
    width,
    height: rect.height,
  };
}

export function mediaRegionViewportBox(
  media: HTMLImageElement | HTMLVideoElement | null,
  region: MediaRegionBox | undefined,
): Box | undefined {
  const content = mediaContentRect(media);

  if (content === undefined) return undefined;

  if (region === undefined) {
    return {
      left: content.left,
      top: content.top,
      right: content.left + content.width,
      bottom: content.top + content.height,
    };
  }

  const left = content.left + region.x * content.width;
  const top = content.top + region.y * content.height;
  const width = region.width * content.width;
  const height = region.height * content.height;

  if (width <= 0 && height <= 0) {
    return {
      left: left - POINT_DOT_HALF_PX,
      top: top - POINT_DOT_HALF_PX,
      right: left + POINT_DOT_HALF_PX,
      bottom: top + POINT_DOT_HALF_PX,
    };
  }

  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
  };
}

export function mediaFrameInSurface(
  content: PixelRect,
  drawn: PixelRect,
  laid: { readonly width: number; readonly height: number },
): PixelRect {
  const scaleX = laid.width > 0 ? drawn.width / laid.width : 1;
  const scaleY = laid.height > 0 ? drawn.height / laid.height : 1;

  return {
    left: (content.left - drawn.left) / scaleX,
    top: (content.top - drawn.top) / scaleY,
    width: content.width / scaleX,
    height: content.height / scaleY,
  };
}

export function normalizeDragRegion(
  content: PixelRect,
  startX: number,
  startY: number,
  endX: number,
  endY: number,
): MediaRegionBox {
  const distance = Math.hypot(endX - startX, endY - startY);

  if (distance < DRAG_THRESHOLD_PX) {
    return {
      x: roundUnit((endX - content.left) / content.width),
      y: roundUnit((endY - content.top) / content.height),
      width: 0,
      height: 0,
    };
  }

  const x1 = clampUnit((startX - content.left) / content.width);
  const y1 = clampUnit((startY - content.top) / content.height);
  const x2 = clampUnit((endX - content.left) / content.width);
  const y2 = clampUnit((endY - content.top) / content.height);

  const left = Math.min(x1, x2);
  const top = Math.min(y1, y2);
  const right = Math.max(x1, x2);
  const bottom = Math.max(y1, y2);

  return {
    x: roundUnit(left),
    y: roundUnit(top),
    width: roundUnit(right - left),
    height: roundUnit(bottom - top),
  };
}

function pickedRegion(
  content: PixelRect,
  startX: number,
  startY: number,
  endX: number,
  endY: number,
): MediaRegionBox | undefined {
  const right = content.left + content.width;
  const bottom = content.top + content.height;

  const startsInside =
    startX >= content.left && startX <= right && startY >= content.top && startY <= bottom;

  const dragged = Math.hypot(endX - startX, endY - startY) >= DRAG_THRESHOLD_PX;

  const crosses =
    Math.min(startX, endX) < right &&
    Math.max(startX, endX) > content.left &&
    Math.min(startY, endY) < bottom &&
    Math.max(startY, endY) > content.top;

  return startsInside || (dragged && crosses)
    ? normalizeDragRegion(content, startX, startY, endX, endY)
    : undefined;
}

export function isBoxRegion(region: MediaRegionBox): boolean {
  return region.width > 0 || region.height > 0;
}

export function regionBoxShown(item: MediaCommentRegion, allRegions: boolean): boolean {
  return isBoxRegion(item.region) && (allRegions || item.open || item.pointed);
}

function sameRect(a: PixelRect | undefined, b: PixelRect | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;

  return (
    Math.abs(a.left - b.left) < 0.5 &&
    Math.abs(a.top - b.top) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5
  );
}

export function MediaCommentSurface({
  media,
  layoutKey,
  picking,
  pending,
  regions,
  allRegions = false,
  onBeforePick,
  onPick,
  onRegionPress,
  onRegionHover,
}: {
  media: HTMLImageElement | HTMLVideoElement | null;
  layoutKey?: string | undefined;
  picking: boolean;
  pending?: MediaRegionBox | undefined;
  regions: readonly MediaCommentRegion[];
  allRegions?: boolean | undefined;
  onBeforePick?: (() => void) | undefined;
  onPick: (region: MediaRegionBox) => void;
  onRegionPress: (id: string) => void;
  onRegionHover?: ((id: string | undefined) => void) | undefined;
}): React.JSX.Element {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const captureRef = useRef<HTMLButtonElement>(null);
  const beforePick = useRef(onBeforePick);
  const [frame, setFrame] = useState<PixelRect | undefined>(undefined);
  const [drag, setDrag] = useState<DragState | undefined>(undefined);

  useLayoutEffect(() => {
    const measure = () => {
      const surface = surfaceRef.current;
      const content = mediaContentRect(media);

      if (surface === null || content === undefined) {
        setFrame((was) => (was === undefined ? was : undefined));

        return;
      }

      const next = mediaFrameInSurface(content, surface.getBoundingClientRect(), {
        width: surface.offsetWidth,
        height: surface.offsetHeight,
      });

      setFrame((was) => (sameRect(was, next) ? was : next));
    };

    measure();
    const observer = new ResizeObserver(measure);

    if (surfaceRef.current !== null) observer.observe(surfaceRef.current);

    if (media !== null) {
      observer.observe(media);
      media.addEventListener("load", measure);
      media.addEventListener("loadedmetadata", measure);
      media.addEventListener("transitionend", measure);
    }

    window.addEventListener("resize", measure);

    return () => {
      observer.disconnect();

      if (media !== null) {
        media.removeEventListener("load", measure);
        media.removeEventListener("loadedmetadata", measure);
        media.removeEventListener("transitionend", measure);
      }

      window.removeEventListener("resize", measure);
    };
  }, [media, layoutKey]);

  useEffect(() => {
    beforePick.current = onBeforePick;
  });

  useEffect(() => {
    if (!picking) setDrag(undefined);
    const room = picking ? dialogRoomOf(surfaceRef.current) : null;

    if (room === null) return undefined;
    let press: { pointerId: number; x: number; y: number } | undefined;

    const down = (event: PointerEvent) => {
      press =
        event.button === 0 && isDialogVeil(event.target)
          ? { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
          : undefined;
    };

    const move = (event: PointerEvent) => {
      const capture = captureRef.current;

      if (press === undefined || capture === null || event.pointerId !== press.pointerId) return;

      if ((event.buttons & 1) === 0) {
        press = undefined;

        return;
      }

      const { pointerId, x, y } = press;

      if (Math.hypot(event.clientX - x, event.clientY - y) < DRAG_THRESHOLD_PX) return;
      press = undefined;
      beforePick.current?.();
      capture.setPointerCapture?.(pointerId);
      flushSync(() =>
        setDrag({
          pointerId,
          startX: x,
          startY: y,
          currentX: event.clientX,
          currentY: event.clientY,
        }),
      );
    };

    room.dataset.regionPicking = "true";
    room.addEventListener("pointerdown", down);
    room.addEventListener("pointermove", move);

    return () => {
      delete room.dataset.regionPicking;
      room.removeEventListener("pointerdown", down);
      room.removeEventListener("pointermove", move);
    };
  }, [picking]);

  const draftRegion =
    drag === undefined || frame === undefined
      ? undefined
      : (() => {
          const content = mediaContentRect(media);

          if (content === undefined) return undefined;

          return pickedRegion(content, drag.startX, drag.startY, drag.currentX, drag.currentY);
        })();

  const regionStyle = (region: MediaRegionBox) =>
    frame === undefined
      ? undefined
      : {
          left: frame.left + region.x * frame.width,
          top: frame.top + region.y * frame.height,
          width: region.width * frame.width,
          height: region.height * frame.height,
        };

  return (
    <div ref={surfaceRef} className="ui-media-comment-surface" data-picking={picking}>
      {frame === undefined
        ? null
        : regions.map((item) => {
            const pinSlot = (
              <span
                className="ui-media-comment-pin-slot"
                data-dimmed={item.dimmed === true}
                style={{
                  left: frame.left + item.region.x * frame.width,
                  top: frame.top + item.region.y * frame.height,
                }}
              >
                {item.pin}
              </span>
            );

            return (
              <Fragment key={item.id}>
                {regionBoxShown(item, allRegions) ? (
                  <div
                    className="ui-media-comment-box"
                    style={regionStyle(item.region)}
                    data-open={item.open}
                    data-pointed={item.pointed}
                    data-dimmed={item.dimmed === true}
                  >
                    <button
                      type="button"
                      className="absolute inset-0 cursor-press border-0 bg-transparent p-0"
                      aria-label={item.label}
                      aria-expanded={item.open}
                      onClick={(event) => {
                        event.stopPropagation();
                        onRegionPress(item.id);
                      }}
                      onPointerEnter={() => onRegionHover?.(item.id)}
                      onPointerLeave={() => onRegionHover?.(undefined)}
                    />
                  </div>
                ) : null}
                {pinSlot}
              </Fragment>
            );
          })}
      {frame === undefined || pending === undefined ? null : isBoxRegion(pending) ? (
        <div className="ui-media-comment-box-pending" style={regionStyle(pending)} />
      ) : (
        <span
          className="ui-media-comment-pending-dot"
          style={{
            left: frame.left + pending.x * frame.width,
            top: frame.top + pending.y * frame.height,
          }}
        />
      )}
      {frame === undefined || draftRegion === undefined || !isBoxRegion(draftRegion) ? null : (
        <div className="ui-media-comment-box-draft" style={regionStyle(draftRegion)} />
      )}
      {picking && frame !== undefined ? (
        <button
          ref={captureRef}
          type="button"
          className="ui-media-comment-capture"
          aria-label="Select region to comment"
          style={{
            left: frame.left,
            top: frame.top,
            width: frame.width,
            height: frame.height,
          }}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            event.stopPropagation();
            onBeforePick?.();
            event.currentTarget.setPointerCapture?.(event.pointerId);
            setDrag({
              pointerId: event.pointerId,
              startX: event.clientX,
              startY: event.clientY,
              currentX: event.clientX,
              currentY: event.clientY,
            });
          }}
          onPointerMove={(event) => {
            if (drag === undefined || event.pointerId !== drag.pointerId) return;
            event.preventDefault();
            event.stopPropagation();
            setDrag((was) =>
              was === undefined
                ? undefined
                : { ...was, currentX: event.clientX, currentY: event.clientY },
            );
          }}
          onPointerUp={(event) => {
            if (drag === undefined || event.pointerId !== drag.pointerId) return;
            event.preventDefault();
            event.stopPropagation();
            const content = mediaContentRect(media);
            const finished = drag;
            setDrag(undefined);

            if (content === undefined) return;

            const region = pickedRegion(
              content,
              finished.startX,
              finished.startY,
              event.clientX,
              event.clientY,
            );

            if (region !== undefined) onPick(region);
          }}
          onPointerCancel={(event) => {
            if (drag !== undefined && event.pointerId === drag.pointerId) setDrag(undefined);
          }}
          onClick={(event) => event.stopPropagation()}
        />
      ) : null}
    </div>
  );
}
