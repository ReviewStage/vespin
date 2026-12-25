import { base64Of } from "@repo/features/attached-files";
import type { FeedbackImage } from "@repo/features/feedback";
import { FEEDBACK_IMAGE_TYPE, FEEDBACK_LIMITS, isFeedbackImageType } from "@repo/features/feedback";
import { imageDimensions, sniffImageType } from "@repo/features/image-signature";
import { ACT_KIND } from "@repo/host/acts";
import { Predicate } from "effect";
import { askAct } from "./act.js";
import { isHeicFile, isPictureFile } from "./picture-files.js";

const IMAGE_INTAKE = {
  KEEP: "keep",
  RECODE: "recode",
  REFUSE: "refuse",
} as const;

type ImageIntake = (typeof IMAGE_INTAKE)[keyof typeof IMAGE_INTAKE];

const RECODE_ROUNDS = [
  { maxEdge: 2000, quality: 0.82 },
  { maxEdge: 1400, quality: 0.6 },
] as const;

const MAX_IMAGE_EDGE = 4_096;

const IMAGE_UNREADABLE = {
  HEIC: (name: string) =>
    `${name} is a HEIC photo, which this browser can't read. Export it as JPEG and attach that.`,
} as const;

export type ImageRead =
  | { readonly image: FeedbackImage }
  | { readonly unreadable: string | undefined };

function imageIntake(
  file: { type: string; name: string; size: number },
  maxBytes: number,
  square: number | undefined,
): ImageIntake {
  if (square !== undefined) {
    return isPictureFile(file) ? IMAGE_INTAKE.RECODE : IMAGE_INTAKE.REFUSE;
  }

  if (isFeedbackImageType(file.type)) {
    return file.size <= maxBytes ? IMAGE_INTAKE.KEEP : IMAGE_INTAKE.RECODE;
  }

  return isPictureFile(file) ? IMAGE_INTAKE.RECODE : IMAGE_INTAKE.REFUSE;
}

function renamedImage(name: string, extension: string): string {
  const stem = name.replace(/\.[^.]*$/, "");

  return `${stem || "screenshot"}.${extension}`;
}

function base64FromBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = reader.result;

      if (Predicate.isString(url)) resolve(url.slice(url.indexOf(",") + 1));
      else reject(new TypeError("FileReader read a data URL as no string"));
    };

    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

interface RecodeRegion {
  readonly sourceX: number;
  readonly sourceY: number;
  readonly sourceWidth: number;
  readonly sourceHeight: number;
  readonly width: number;
  readonly height: number;
}

function recodeRegion(
  bitmap: ImageBitmap,
  maxEdge: number,
  square: number | undefined,
): RecodeRegion {
  const { width, height } = bitmap;

  if (square === undefined) {
    const scale = Math.min(1, maxEdge / Math.max(width, height));

    return {
      sourceX: 0,
      sourceY: 0,
      sourceWidth: width,
      sourceHeight: height,
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
    };
  }

  const shorter = Math.min(width, height);

  return {
    sourceX: (width - shorter) / 2,
    sourceY: (height - shorter) / 2,
    sourceWidth: shorter,
    sourceHeight: shorter,
    width: square,
    height: square,
  };
}

async function recodedImage(
  file: File,
  maxBytes: number,
  square: number | undefined,
): Promise<FeedbackImage | undefined> {
  const bitmap = await createImageBitmap(file);

  try {
    for (const round of RECODE_ROUNDS) {
      const region = recodeRegion(bitmap, round.maxEdge, square);
      const canvas = document.createElement("canvas");
      canvas.width = region.width;
      canvas.height = region.height;
      const context = canvas.getContext("2d");

      if (!context) return undefined;
      context.drawImage(
        bitmap,
        region.sourceX,
        region.sourceY,
        region.sourceWidth,
        region.sourceHeight,
        0,
        0,
        canvas.width,
        canvas.height,
      );

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, FEEDBACK_IMAGE_TYPE.WEBP, round.quality),
      );

      if (!blob) return undefined;

      if (blob.size > maxBytes) continue;

      return {
        name: renamedImage(file.name, "webp"),
        mediaType: FEEDBACK_IMAGE_TYPE.WEBP,
        base64: await base64FromBlob(blob),
      };
    }

    return undefined;
  } finally {
    bitmap.close();
  }
}

function bytesOfBase64(base64: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

async function jpegOfHeic(file: File): Promise<File | undefined> {
  try {
    const photo = base64Of(new Uint8Array(await file.arrayBuffer()));
    const { base64 } = await askAct(ACT_KIND.MAC_PHOTO_TO_JPEG, { base64: photo });

    return new File([bytesOfBase64(base64)], renamedImage(file.name, "jpg"), {
      type: FEEDBACK_IMAGE_TYPE.JPEG,
    });
  } catch {
    return undefined;
  }
}

async function encodedImage(
  file: File,
  maxBytes: number,
  square: number | undefined,
): Promise<FeedbackImage | undefined> {
  const intake = imageIntake(file, maxBytes, square);

  if (intake === IMAGE_INTAKE.REFUSE) return undefined;

  try {
    if (intake === IMAGE_INTAKE.KEEP && isFeedbackImageType(file.type)) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const sniffed = sniffImageType(bytes);
      const dimensions = sniffed === undefined ? undefined : imageDimensions(bytes, sniffed);

      if (
        dimensions !== undefined &&
        Math.max(dimensions.width, dimensions.height) > MAX_IMAGE_EDGE
      ) {
        return await recodedImage(file, maxBytes, square);
      }

      return { name: file.name, mediaType: file.type, base64: base64Of(bytes) };
    }

    return await recodedImage(file, maxBytes, square);
  } catch {
    return undefined;
  }
}

export async function encodeImage(
  file: File,
  maxBytes: number = FEEDBACK_LIMITS.IMAGE_MAX_BYTES,
  square?: number,
): Promise<ImageRead> {
  const heic = isHeicFile(file);
  const jpeg = heic ? await jpegOfHeic(file) : undefined;
  const image = await encodedImage(jpeg ?? file, maxBytes, square);

  if (image !== undefined) return { image };

  return { unreadable: heic && jpeg === undefined ? IMAGE_UNREADABLE.HEIC(file.name) : undefined };
}
