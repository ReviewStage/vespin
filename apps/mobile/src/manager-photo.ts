import { ACT_KIND } from "@repo/host/acts";
import {
  MANAGER_PHOTO_REFUSAL,
  MANAGER_PHOTO_REFUSAL_WORDS,
  type ManagerPhotoRefusal,
} from "@repo/wire/agents";
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { launchImageLibraryAsync } from "expo-image-picker";
import type { useHostActs } from "./host/host-provider.js";
import { deleteSaved } from "./use-attached-pictures.js";

const PHOTO_EDGE = 4096;

const PHOTO_QUALITY = 0.9;

const PHOTO_TYPE = "image/jpeg";

const PHOTO_NOT_SAVED = "The photo was not saved.";

function photoRefusalWords(photoRefusal: ManagerPhotoRefusal | undefined): string {
  return photoRefusal === undefined ? PHOTO_NOT_SAVED : MANAGER_PHOTO_REFUSAL_WORDS[photoRefusal];
}

async function savedJpeg(uri: string): Promise<string> {
  const decoded = ImageManipulator.manipulate(uri, {
    maxWidth: PHOTO_EDGE,
    maxHeight: PHOTO_EDGE,
  });

  try {
    const image = await decoded.renderAsync();
    const saved = await image.saveAsync({ compress: PHOTO_QUALITY, format: SaveFormat.JPEG });

    return saved.uri;
  } finally {
    decoded.release();
  }
}

export async function pickManagerPhoto(): Promise<string | undefined> {
  const picked = await launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });

  return picked.assets?.[0]?.uri;
}

export async function sendManagerPhoto(
  acts: ReturnType<typeof useHostActs>,
  agentId: string,
  uri: string,
): Promise<string | undefined> {
  const jpeg = await savedJpeg(uri).catch(() => undefined);

  if (jpeg === undefined) return MANAGER_PHOTO_REFUSAL_WORDS[MANAGER_PHOTO_REFUSAL.UNREADABLE];

  try {
    const file = new File(jpeg);

    const presigned = await acts[ACT_KIND.AGENTS_ATTACHMENT_UPLOAD]({
      agentId,
      mediaType: PHOTO_TYPE,
      byteCount: file.size,
    });

    if ("failure" in presigned) return photoRefusalWords(presigned.photoRefusal);

    const { status } = await file.upload(presigned.url, {
      httpMethod: "PUT",
      headers: { ...presigned.headers },
      sessionType: "foreground",
    });

    if (status < 200 || status >= 300) return PHOTO_NOT_SAVED;

    const kept = await acts[ACT_KIND.AGENTS_MANAGER_CHANGE]({
      agentId,
      photo: { upload: presigned.upload, mediaType: PHOTO_TYPE },
    });

    return "failure" in kept ? photoRefusalWords(kept.photoRefusal) : undefined;
  } finally {
    deleteSaved(jpeg);
  }
}
