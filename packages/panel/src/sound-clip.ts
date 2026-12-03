import type { AccountSounds } from "@repo/features/account-preferences-live";
import { sniffAudioType } from "@repo/features/audio-signature";
import {
  SOUND_CLIP_BOUNDS,
  SOUND_CLIP_SLOT,
  type Sound,
  type SoundClipSlot,
} from "@repo/features/sound-clip-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { setCustomSoundClip, soundClipSeconds } from "@repo/ui/completion-sound";
import { COMPLETION_SOUND, type CustomCompletionSound } from "@repo/wire/app-settings";
import { useQuery } from "@tanstack/react-query";
import { Result } from "effect";
import { Base64 } from "effect/encoding";
import { useEffect } from "react";
import { useAccountPreferences } from "./account-choices.js";
import { askAct } from "./act.js";
import { appStateQuery, selectAppSettingsView } from "./use-app-state.js";

const CLIP_REFUSAL = {
  KIND: (name: string) => `${name} isn't a WAV, MP3, M4A, or Ogg file.`,
  TOO_LARGE: (name: string) =>
    `${name} is over ${String(SOUND_CLIP_BOUNDS.MAX_BYTES / 1_000_000)} MB, too large to add.`,
  UNREADABLE: (name: string) => `${name} could not be played.`,
} as const;

export function soundNameOfFile(file: File): string {
  const stem = file.name.replace(/\.[^.]+$/u, "").trim();

  return (stem === "" ? file.name : stem).slice(0, SOUND_CLIP_BOUNDS.MAX_NAME_CHARS);
}

export const CLIP_ACCEPT =
  "audio/wav,audio/mpeg,audio/mp4,audio/aac,audio/ogg,.wav,.mp3,.m4a,.aac,.ogg,.oga";

export type ClipRead =
  | { readonly clip: string; readonly bytes: Uint8Array }
  | { readonly refusal: string };

export const CLIP_SOUND_OF_SLOT = {
  [SOUND_CLIP_SLOT.FINISH]: COMPLETION_SOUND.CUSTOM,
  [SOUND_CLIP_SLOT.ASK]: COMPLETION_SOUND.CUSTOM_ASK,
} as const satisfies Record<SoundClipSlot, CustomCompletionSound>;

const loaded = new Map<SoundClipSlot, string>();

const wanted = new Map<SoundClipSlot, string>();

export async function clipOfFile(file: File): Promise<ClipRead> {
  if (file.size > SOUND_CLIP_BOUNDS.MAX_BYTES)
    return { refusal: CLIP_REFUSAL.TOO_LARGE(file.name) };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffAudioType(bytes);

  if (type === undefined) return { refusal: CLIP_REFUSAL.KIND(file.name) };

  if ((await soundClipSeconds(bytes)) === undefined) {
    return { refusal: CLIP_REFUSAL.UNREADABLE(file.name) };
  }

  return { clip: `data:${type};base64,${Base64.encode(bytes)}`, bytes };
}

export function clipLoaded(slot: SoundClipSlot, sha256: string, bytes: Uint8Array): Promise<void> {
  loaded.set(slot, sha256);
  wanted.set(slot, sha256);

  return setCustomSoundClip(CLIP_SOUND_OF_SLOT[slot], bytes);
}

function clipLetGo(slot: SoundClipSlot): Promise<void> {
  loaded.delete(slot);
  wanted.delete(slot);

  return setCustomSoundClip(CLIP_SOUND_OF_SLOT[slot], undefined);
}

export async function soundBytes(
  id: string,
): Promise<{ readonly sha256: string; readonly bytes: Uint8Array } | undefined> {
  const answer = await askAct(ACT_KIND.SOUND_READ, { id }).catch(() => undefined);

  if (answer === undefined || "failure" in answer || answer.clip === null) return undefined;
  const bytes = Base64.decode(answer.clip.base64);

  return Result.isFailure(bytes) ? undefined : { sha256: answer.clip.sha256, bytes: bytes.success };
}

async function loadClip(slot: SoundClipSlot, id: string, sha256: string): Promise<void> {
  wanted.set(slot, sha256);
  const read = await soundBytes(id);

  if (wanted.get(slot) !== sha256) return;

  if (read === undefined || read.sha256 !== sha256) {
    if (loaded.has(slot)) await clipLetGo(slot);

    return;
  }

  await clipLoaded(slot, sha256, read.bytes);
}

const selectFinishClipChosen = (state: AppStateSnapshot): boolean =>
  selectAppSettingsView(state)?.completionSound === COMPLETION_SOUND.CUSTOM;

const selectAskClipChosen = (state: AppStateSnapshot): boolean =>
  selectAppSettingsView(state)?.askSound === COMPLETION_SOUND.CUSTOM_ASK;

function useClipLoaded(
  slot: SoundClipSlot,
  chosen: boolean,
  sound: Sound | undefined,
  read: boolean,
) {
  const id = sound?.id;
  const sha256 = sound?.sha256;
  useEffect(() => {
    if (!read) return;

    if (id === undefined || sha256 === undefined) {
      if (loaded.has(slot)) clipLetGo(slot).catch(() => undefined);
      else wanted.delete(slot);

      return;
    }

    if (!chosen) wanted.delete(slot);
    else if (sha256 !== loaded.get(slot)) loadClip(slot, id, sha256).catch(() => undefined);
  }, [slot, read, id, sha256, chosen]);
}

export function chosenSound(
  sounds: AccountSounds | undefined,
  slot: SoundClipSlot,
): Sound | undefined {
  const id = sounds?.choices[slot];

  return id === undefined ? undefined : sounds?.list.find((sound) => sound.id === id);
}

export function useSoundClipLoaded(): void {
  const preferences = useAccountPreferences().data;
  const finish = useQuery({ ...appStateQuery, select: selectFinishClipChosen }).data === true;
  const ask = useQuery({ ...appStateQuery, select: selectAskClipChosen }).data === true;
  const read = preferences !== undefined;
  const sounds = preferences?.sounds;
  useClipLoaded(SOUND_CLIP_SLOT.FINISH, finish, chosenSound(sounds, SOUND_CLIP_SLOT.FINISH), read);
  useClipLoaded(SOUND_CLIP_SLOT.ASK, ask, chosenSound(sounds, SOUND_CLIP_SLOT.ASK), read);
}
