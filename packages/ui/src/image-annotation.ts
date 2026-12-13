export const ANNOTATION_CORNER = {
  NW: "nw",
  NE: "ne",
  SW: "sw",
  SE: "se",
} as const;

export type AnnotationCorner = (typeof ANNOTATION_CORNER)[keyof typeof ANNOTATION_CORNER];

export interface AnnotationPoint {
  readonly x: number;
  readonly y: number;
}

export interface AnnotationRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface AnnotationBox extends AnnotationRect {
  readonly id: string;
}

export const MIN_BOX_FRACTION = 0.015;

const STROKE_RATIO = 0.0045;
const MIN_STROKE_PX = 3;
const MAX_STROKE_PX = 10;
const HALO_EXTRA_PX = 3;
const CORNER_RADIUS_FACTOR = 2;
const BADGE_SIZE_FACTOR = 5.5;
const MIN_BADGE_PX = 20;
const MAX_BADGE_PX = 40;
const MAX_EXPORT_EDGE_PX = 4096;

function clamp(value: number, least: number, most: number): number {
  return Math.min(most, Math.max(least, value));
}

export function clampPoint(point: AnnotationPoint): AnnotationPoint {
  return { x: clamp(point.x, 0, 1), y: clamp(point.y, 0, 1) };
}

export function rectFromDrag(
  start: AnnotationPoint,
  end: AnnotationPoint,
): AnnotationRect | undefined {
  const from = clampPoint(start);
  const to = clampPoint(end);
  const x = Math.min(from.x, to.x);
  const y = Math.min(from.y, to.y);
  const width = Math.abs(to.x - from.x);
  const height = Math.abs(to.y - from.y);

  if (width < MIN_BOX_FRACTION || height < MIN_BOX_FRACTION) return undefined;

  return { x, y, width, height };
}

export function boxFromDrag(
  start: AnnotationPoint,
  end: AnnotationPoint,
  id: string,
): AnnotationBox | undefined {
  const rect = rectFromDrag(start, end);

  return rect === undefined ? undefined : { id, ...rect };
}

export function movedBox(box: AnnotationBox, dx: number, dy: number): AnnotationBox {
  const x = clamp(box.x + dx, 0, 1 - box.width);
  const y = clamp(box.y + dy, 0, 1 - box.height);

  return { ...box, x, y };
}

export function resizedBox(
  box: AnnotationBox,
  corner: AnnotationCorner,
  to: AnnotationPoint,
): AnnotationBox {
  const point = clampPoint(to);
  const right = box.x + box.width;
  const bottom = box.y + box.height;

  switch (corner) {
    case ANNOTATION_CORNER.NW: {
      const x = clamp(point.x, 0, right - MIN_BOX_FRACTION);
      const y = clamp(point.y, 0, bottom - MIN_BOX_FRACTION);

      return { ...box, x, y, width: right - x, height: bottom - y };
    }

    case ANNOTATION_CORNER.NE: {
      const nextRight = clamp(point.x, box.x + MIN_BOX_FRACTION, 1);
      const y = clamp(point.y, 0, bottom - MIN_BOX_FRACTION);

      return { ...box, y, width: nextRight - box.x, height: bottom - y };
    }

    case ANNOTATION_CORNER.SW: {
      const x = clamp(point.x, 0, right - MIN_BOX_FRACTION);
      const nextBottom = clamp(point.y, box.y + MIN_BOX_FRACTION, 1);

      return { ...box, x, width: right - x, height: nextBottom - box.y };
    }

    case ANNOTATION_CORNER.SE: {
      const nextRight = clamp(point.x, box.x + MIN_BOX_FRACTION, 1);
      const nextBottom = clamp(point.y, box.y + MIN_BOX_FRACTION, 1);

      return { ...box, width: nextRight - box.x, height: nextBottom - box.y };
    }

    default: {
      const unexpected: never = corner;

      throw new Error(`Unknown annotation corner: ${String(unexpected)}`);
    }
  }
}

function drawRoundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

function drawBadge(
  context: CanvasRenderingContext2D,
  label: string,
  x: number,
  y: number,
  size: number,
  fill: string,
  ink: string,
  halo: string,
): void {
  const radius = size / 2;
  const cx = x + radius;
  const cy = y + radius;

  context.save();
  context.beginPath();
  context.arc(cx, cy, radius, 0, Math.PI * 2);
  context.fillStyle = fill;
  context.fill();
  context.lineWidth = 2;
  context.strokeStyle = halo;
  context.stroke();

  context.fillStyle = ink;
  context.font = `600 ${String(Math.round(size * 0.56))}px system-ui, -apple-system, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(label, cx, cy + 0.5);
  context.restore();
}

function drawAnnotationsOnCanvas(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  boxes: readonly AnnotationBox[],
  strokeColor: string,
  badgeTextColor: string,
): void {
  const stroke = clamp(
    Math.round(Math.min(width, height) * STROKE_RATIO),
    MIN_STROKE_PX,
    MAX_STROKE_PX,
  );

  const radius = stroke * CORNER_RADIUS_FACTOR;
  const badgeSize = clamp(Math.round(stroke * BADGE_SIZE_FACTOR), MIN_BADGE_PX, MAX_BADGE_PX);
  const numbered = boxes.length > 1;

  for (const [index, box] of boxes.entries()) {
    const x = Math.round(box.x * width);
    const y = Math.round(box.y * height);
    const w = Math.max(1, Math.round(box.width * width));
    const h = Math.max(1, Math.round(box.height * height));

    context.save();
    drawRoundedRect(context, x, y, w, h, radius);
    context.lineWidth = stroke + HALO_EXTRA_PX;
    context.strokeStyle = badgeTextColor;
    context.stroke();

    context.lineWidth = stroke;
    context.strokeStyle = strokeColor;
    context.stroke();
    context.restore();

    if (numbered) {
      const badgeX = clamp(x - Math.round(badgeSize * 0.35), 2, Math.max(2, width - badgeSize - 2));

      const badgeY = clamp(
        y - Math.round(badgeSize * 0.35),
        2,
        Math.max(2, height - badgeSize - 2),
      );

      drawBadge(
        context,
        String(index + 1),
        badgeX,
        badgeY,
        badgeSize,
        strokeColor,
        badgeTextColor,
        badgeTextColor,
      );
    }
  }
}

export async function compositeAnnotatedImage(
  image: HTMLImageElement,
  boxes: readonly AnnotationBox[],
  strokeColor: string,
  badgeTextColor: string,
): Promise<Blob | undefined> {
  const naturalWidth = image.naturalWidth;
  const naturalHeight = image.naturalHeight;

  if (naturalWidth === 0 || naturalHeight === 0) return undefined;

  const scale = Math.min(1, MAX_EXPORT_EDGE_PX / Math.max(naturalWidth, naturalHeight));
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");

  if (context === null) return undefined;
  context.drawImage(image, 0, 0, width, height);
  drawAnnotationsOnCanvas(context, width, height, boxes, strokeColor, badgeTextColor);

  return await new Promise<Blob | undefined>((resolve) => {
    canvas.toBlob((blob) => resolve(blob ?? undefined), "image/png");
  });
}
