import type { Sound } from "@repo/wire/account";

export {
  SOUND_CLIP_BOUNDS,
  SOUND_CLIP_QUERY,
  SOUND_CLIP_SLOT,
  SOUND_CLIP_TYPE,
  type Sound,
  type SoundClip,
  type SoundClipSlot,
  type SoundClipType,
  soundAddRequestSchema,
  soundChoiceRequestSchema,
  soundClipOfDataUrl,
  soundClipSlotSchema,
  soundClipTypeSchema,
  soundIdSchema,
  soundRenameRequestSchema,
} from "@repo/wire/account";

export const UNSAVED_SOUND_SHA256 = "";

export function soundSaved(sound: Sound): boolean {
  return sound.sha256 !== UNSAVED_SOUND_SHA256;
}
