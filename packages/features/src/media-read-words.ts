export const MEDIA_READ_WORDS = {
  PICTURE_FAILED: "Couldn't load image",
  VIDEO_FAILED: "Couldn't load video",
  AUDIO_FAILED: "Couldn't load audio",
  FILE_FAILED: "Couldn't load file",
  UNLOADED: (name: string) => `Couldn't load ${name}.`,
  NOT_AVAILABLE: "not available",
  FILES_FAILED: "Couldn't load some files.",
} as const;
