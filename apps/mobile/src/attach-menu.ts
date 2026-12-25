import { type ComposerMenu, GLYPH } from "@repo/ui-native";
import type { AttachPresses } from "./use-attached-pictures.js";

const ATTACH_WORDS = {
  TAKE_PHOTO_OR_VIDEO: "Take Photo or Video",
  PHOTO_LIBRARY: "Photo Library",
  CHOOSE_FILES: "Choose Files",
} as const;

export function attachActions(presses: AttachPresses): ComposerMenu["actions"] {
  return [
    { label: ATTACH_WORDS.TAKE_PHOTO_OR_VIDEO, symbol: GLYPH.CAMERA, onPress: presses.camera },
    { label: ATTACH_WORDS.PHOTO_LIBRARY, symbol: GLYPH.PHOTO_LIBRARY, onPress: presses.library },
    { label: ATTACH_WORDS.CHOOSE_FILES, symbol: GLYPH.CHOOSE_FILES, onPress: presses.files },
  ];
}

export function attachMenu(presses: AttachPresses | undefined): ComposerMenu | undefined {
  return presses === undefined ? undefined : { actions: attachActions(presses) };
}
