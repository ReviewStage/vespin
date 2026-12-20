import { PRODUCT_NAME } from "./product-name.js";

export const MEDIA_READ_WORDS = {
  PICTURE_FAILED: "Couldn't load image",
  VIDEO_FAILED: "Couldn't load video",
  AUDIO_FAILED: "Couldn't load audio",
  FILE_FAILED: "Couldn't load file",
  UNLOADED: (name: string) => `Couldn't load ${name}.`,
  NOT_AVAILABLE: "not available",
  FILES_FAILED: "Couldn't load some files.",
  VIDEO_IN_APP: `Video plays in ${PRODUCT_NAME}`,
  AUDIO_IN_APP: `Audio plays in ${PRODUCT_NAME}`,
} as const;
