import { font as systemFont } from "@expo/ui/swift-ui/modifiers";

type FontParams = Parameters<typeof systemFont>[0];

type TextStyle = NonNullable<FontParams["textStyle"]>;

type Weight = NonNullable<FontParams["weight"]>;

const FACE = {
  TEXT: "Geist-Regular",
  CODE: "GeistMono-Regular",
} as const;

const STYLE_POINTS: Record<TextStyle, number> = {
  largeTitle: 34,
  title: 28,
  title2: 22,
  title3: 20,
  headline: 17,
  body: 17,
  callout: 16,
  subheadline: 15,
  footnote: 13,
  caption: 12,
  caption2: 11,
};

const STYLE_WEIGHT: Partial<Record<TextStyle, Weight>> = { headline: "semibold" };

const LEADING = "tight";

export function font(params: FontParams): ReturnType<typeof systemFont> {
  const { design, textStyle } = params;

  if (textStyle === undefined || design === "rounded" || design === "serif") {
    return systemFont(params);
  }

  const custom: FontParams = {
    leading: LEADING,
    ...params,
    family: design === "monospaced" ? FACE.CODE : FACE.TEXT,
  };

  const weight = params.weight ?? STYLE_WEIGHT[textStyle];

  custom.size = params.size ?? STYLE_POINTS[textStyle];

  if (weight !== undefined) custom.weight = weight;

  return systemFont(custom);
}
