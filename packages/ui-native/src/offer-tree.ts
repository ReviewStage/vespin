import { useMemo } from "react";
import { PixelRatio, useColorScheme } from "react-native";
import { useScaledSize } from "./accessibility.js";
import type { MentionCrumb, MentionSuggestionGroup } from "./composer-head.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { type PreviewLook, type PreviewNode, suggestionMark } from "./row-preview-model.js";
import { toneColor, useColors } from "./tokens/colors.js";

export interface OfferSource {
  readonly query: string;
  readonly groups: readonly MentionSuggestionGroup[];
  readonly empty: string | undefined;
  readonly crumb: MentionCrumb | undefined;
}

interface OfferGlyph {
  readonly asset?: string | undefined;
  readonly system?: string | undefined;
}

interface OfferRow {
  readonly id: string;
  readonly title: string;
  readonly detail?: string | undefined;
  readonly opens: boolean;
  readonly mark: PreviewNode;
}

interface OfferTree {
  readonly query: string;
  readonly groups: readonly {
    readonly title?: string | undefined;
    readonly rows: readonly OfferRow[];
  }[];
  readonly crumb?: { readonly title: string; readonly mark: PreviewNode } | undefined;
  readonly empty?: string | undefined;
  readonly chevron: OfferGlyph;
  readonly back: OfferGlyph;
  readonly inks: {
    readonly text: string;
    readonly muted: string;
    readonly selected: string;
  };
}

const OFFER_PRESS = { PICK: "pick", BACK: "back" } as const;

export type OfferPress =
  | {
      readonly kind: typeof OFFER_PRESS.PICK;
      readonly query: string;
      readonly group: number;
      readonly id: string;
    }
  | { readonly kind: typeof OFFER_PRESS.BACK; readonly query: string };

export interface FieldOffer {
  readonly trees: OfferTrees;
  readonly onPress: (press: OfferPress) => void;
}

export function offerPressOf(told: {
  readonly kind: string;
  readonly query: string;
  readonly group?: number | undefined;
  readonly id?: string | undefined;
}): OfferPress | undefined {
  if (told.kind === OFFER_PRESS.BACK) return { kind: OFFER_PRESS.BACK, query: told.query };

  if (told.kind !== OFFER_PRESS.PICK || told.group === undefined || told.id === undefined) {
    return undefined;
  }

  return { kind: OFFER_PRESS.PICK, query: told.query, group: told.group, id: told.id };
}

function offerGlyph(glyph: Parameters<typeof glyphImage>[0]): OfferGlyph {
  const image = glyphImage(glyph);

  return "assetName" in image ? { asset: image.assetName } : { system: image.systemName };
}

function offerTree(source: OfferSource, look: PreviewLook, selected: string): OfferTree {
  const { crumb } = source;

  return {
    query: source.query,
    groups: source.groups.map((group) => ({
      title: crumb === undefined ? group.title : undefined,
      rows: group.rows.map((row) => ({
        id: row.id,
        title: row.name,
        detail: row.detail === "" ? undefined : row.detail,
        opens: row.opens === true,
        mark: suggestionMark(row.glyph, row.mark, look),
      })),
    })),
    crumb:
      crumb === undefined
        ? undefined
        : { title: crumb.name, mark: suggestionMark(crumb.glyph, undefined, look) },
    empty: source.empty,
    chevron: offerGlyph(GLYPH.DISCLOSURE),
    back: offerGlyph(GLYPH.BACK),
    inks: { text: look.colors.TEXT, muted: look.colors.TEXT_MUTED, selected },
  };
}

export interface OfferTrees {
  readonly offer: string | undefined;
  readonly bare: string | undefined;
}

export function useOfferTrees(
  current: OfferSource | undefined,
  bare: OfferSource | undefined,
): OfferTrees {
  const colors = useColors();
  const scale = useScaledSize(1);
  const dark = useColorScheme() === "dark";

  const look = useMemo(
    (): PreviewLook => ({
      colors,
      tone: (tone) => toneColor(colors, tone),
      scale,
      dark,
      pixelRatio: PixelRatio.get(),
    }),
    [colors, scale, dark],
  );

  const offer = useMemo(
    () =>
      current === undefined ? undefined : JSON.stringify(offerTree(current, look, colors.SELECTED)),
    [current, look, colors.SELECTED],
  );

  const held = useMemo(
    () => (bare === undefined ? undefined : JSON.stringify(offerTree(bare, look, colors.SELECTED))),
    [bare, look, colors.SELECTED],
  );

  return { offer, bare: held };
}

export function offerPressed(
  press: OfferPress,
  offered: (OfferSource & { readonly pick: (group: string, id: string) => void }) | undefined,
): void {
  if (offered === undefined || offered.query !== press.query) return;

  if (press.kind === OFFER_PRESS.BACK) {
    offered.crumb?.onBack();
  } else {
    const group = offered.groups[press.group];

    if (group !== undefined) offered.pick(group.title, press.id);
  }
}
