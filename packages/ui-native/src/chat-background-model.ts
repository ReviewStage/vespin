export const CHAT_BACKGROUND_FILL = {
  DARK: { CARD: "#1a1a1acc", EDGE: "#ffffff1f", RED_WORDS: "#00000059" },
  LIGHT: { CARD: "#ffffffb3", EDGE: "#0000001a", RED_WORDS: "#ffffffbf" },
} as const;

const ORIGINAL_BLUR_RADIUS = 20;

const ORIGINAL_SCRIM = { DARK: "#000000cc", LIGHT: "#ffffffca" } as const;

export interface PhotoTreatment {
  readonly blurRadius: number;
  readonly scrim: string;
}

export function photoTreatment(
  photo: { readonly dark: string; readonly light: string },
  theme: keyof typeof ORIGINAL_SCRIM,
): PhotoTreatment | undefined {
  return photo.dark === photo.light
    ? { blurRadius: ORIGINAL_BLUR_RADIUS, scrim: ORIGINAL_SCRIM[theme] }
    : undefined;
}
