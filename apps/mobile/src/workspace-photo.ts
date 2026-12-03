import { encodeWithin } from "@repo/features/picture-fit";
import { PHOTO_REFUSAL, WORKSPACE_PHOTO_EDGE } from "@repo/features/workspace-settings-words";
import {
  WORKSPACE_PHOTO_BOUNDS,
  WORKSPACE_PHOTO_TYPE,
  workspacePhotoOfDataUrl,
} from "@repo/features/workspace-wire";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { launchImageLibraryAsync } from "expo-image-picker";
import { deleteSaved } from "./use-attached-pictures.js";

const UNNAMED_PHOTO = "The photo";

const FIRST_QUALITY = 0.85;

export type PhotoPicked =
  | { readonly canceled: true }
  | { readonly photo: string }
  | { readonly refusal: string };

async function squareJpeg(uri: string, width: number, height: number): Promise<string> {
  const longer = Math.max(width, height);
  const shorter = Math.min(width, height);
  const side = Math.min(longer, Math.ceil((WORKSPACE_PHOTO_EDGE * longer) / shorter));
  const decoded = ImageManipulator.manipulate(uri, { maxWidth: side, maxHeight: side });

  try {
    const scaled = await decoded.renderAsync();
    const cut = Math.min(scaled.width, scaled.height);
    const edge = Math.min(cut, WORKSPACE_PHOTO_EDGE);

    const square = ImageManipulator.manipulate(scaled)
      .crop({
        originX: Math.floor((scaled.width - cut) / 2),
        originY: Math.floor((scaled.height - cut) / 2),
        width: cut,
        height: cut,
      })
      .resize({ width: edge, height: edge });

    try {
      const image = await square.renderAsync();

      return await encodeWithin(
        async (quality) => {
          const saved = await image.saveAsync({
            compress: quality,
            format: SaveFormat.JPEG,
            base64: true,
          });

          deleteSaved(saved.uri);

          if (saved.base64 === undefined) throw new Error("The photo was saved without its bytes.");

          return saved.base64;
        },
        WORKSPACE_PHOTO_BOUNDS.MAX_BYTES,
        FIRST_QUALITY,
      );
    } finally {
      square.release();
    }
  } finally {
    decoded.release();
  }
}

export async function pickWorkspacePhoto(): Promise<PhotoPicked> {
  const picked = await launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 1,
  });

  const asset = picked.canceled ? undefined : picked.assets[0];

  if (asset === undefined) return { canceled: true };
  const name = asset.fileName ?? UNNAMED_PHOTO;

  const base64 = await squareJpeg(asset.uri, asset.width, asset.height).catch(() => undefined);

  if (base64 === undefined) return { refusal: PHOTO_REFUSAL.UNREADABLE(name) };
  const photo = `data:${WORKSPACE_PHOTO_TYPE.JPEG};base64,${base64}`;
  const bytes = workspacePhotoOfDataUrl(photo)?.bytes.length;

  if (bytes === undefined) return { refusal: PHOTO_REFUSAL.UNREADABLE(name) };

  return bytes > WORKSPACE_PHOTO_BOUNDS.MAX_BYTES
    ? { refusal: PHOTO_REFUSAL.TOO_LARGE(name) }
    : { photo };
}
