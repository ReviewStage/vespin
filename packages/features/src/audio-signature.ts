export const AUDIO_TYPE = {
  WAV: "audio/wav",
  MP3: "audio/mpeg",
  M4A: "audio/mp4",
  AAC: "audio/aac",
  OGG: "audio/ogg",
} as const;

export type AudioType = (typeof AUDIO_TYPE)[keyof typeof AUDIO_TYPE];

const RIFF = [0x52, 0x49, 0x46, 0x46] as const;
const WAVE = [0x57, 0x41, 0x56, 0x45] as const;
const ID3 = [0x49, 0x44, 0x33] as const;
const FTYP = [0x66, 0x74, 0x79, 0x70] as const;
const OGGS = [0x4f, 0x67, 0x67, 0x53] as const;

function startsWith(bytes: Uint8Array, signature: readonly number[], at = 0): boolean {
  return signature.every((byte, index) => bytes[at + index] === byte);
}

function frameType(bytes: Uint8Array): AudioType | undefined {
  const [first, second] = bytes;

  if (first !== 0xff || second === undefined || (second & 0xe0) !== 0xe0) return undefined;

  return (second & 0x06) === 0 ? AUDIO_TYPE.AAC : AUDIO_TYPE.MP3;
}

export function sniffAudioType(bytes: Uint8Array): AudioType | undefined {
  if (startsWith(bytes, RIFF) && startsWith(bytes, WAVE, 8)) return AUDIO_TYPE.WAV;

  if (startsWith(bytes, ID3)) return AUDIO_TYPE.MP3;

  if (startsWith(bytes, FTYP, 4)) return AUDIO_TYPE.M4A;

  if (startsWith(bytes, OGGS)) return AUDIO_TYPE.OGG;

  return frameType(bytes);
}
