import { skillWord } from "@repo/features/skill-word";
import { COMMAND_WORDS, SLASH_COMMAND, type SlashCommand } from "@repo/features/slash-command";
import { useMemo } from "react";
import { PixelRatio, useColorScheme } from "react-native";
import { useSizeScale } from "./accessibility.js";
import type { MentionCrumb, MentionSuggestion, MentionSuggestionGroup } from "./composer-head.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { type PreviewLook, type PreviewNode, suggestionMark } from "./row-preview-model.js";
import { toneColor, useColors } from "./tokens/colors.js";

export const OFFER_SIGIL = { MENTION: "@", SKILL: "/" } as const;

type OfferSigil = (typeof OFFER_SIGIL)[keyof typeof OFFER_SIGIL];

const SLASH_GROUP = { COMMANDS: "Commands", SKILLS: "Skills" } as const;

const COMMAND_GLYPH = {
  [SLASH_COMMAND.MODEL]: GLYPH.MODELS,
  [SLASH_COMMAND.COMPACT]: GLYPH.COMPACTED,
  [SLASH_COMMAND.CLEAR]: GLYPH.NEW_SESSION,
  [SLASH_COMMAND.NEW]: GLYPH.NEW_SESSION,
  [SLASH_COMMAND.GOAL]: GLYPH.GOAL,
} as const satisfies Record<SlashCommand, Glyph>;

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
  readonly owner?: PreviewNode | undefined;
  readonly heard?: string | undefined;
  readonly leading?: true | undefined;
}

interface OfferTree {
  readonly sigil: OfferSigil;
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
      readonly sigil: OfferSigil;
      readonly query: string;
      readonly group: number;
      readonly id: string;
    }
  | { readonly kind: typeof OFFER_PRESS.BACK; readonly sigil: OfferSigil; readonly query: string };

export interface FieldOffer {
  readonly trees: OfferTrees;
  readonly onPress: (press: OfferPress) => void;
}

export function offerPressOf(told: {
  readonly kind: string;
  readonly sigil?: string | undefined;
  readonly query: string;
  readonly group?: number | undefined;
  readonly id?: string | undefined;
}): OfferPress | undefined {
  const sigil = Object.values(OFFER_SIGIL).find((each) => each === told.sigil);

  if (sigil === undefined) return undefined;

  if (told.kind === OFFER_PRESS.BACK) return { kind: OFFER_PRESS.BACK, sigil, query: told.query };

  if (told.kind !== OFFER_PRESS.PICK || told.group === undefined || told.id === undefined) {
    return undefined;
  }

  return { kind: OFFER_PRESS.PICK, sigil, query: told.query, group: told.group, id: told.id };
}

function offerGlyph(glyph: Parameters<typeof glyphImage>[0]): OfferGlyph {
  const image = glyphImage(glyph);

  return "assetName" in image ? { asset: image.assetName } : { system: image.systemName };
}

function offerTree(
  sigil: OfferSigil,
  source: OfferSource,
  look: PreviewLook,
  selected: string,
): OfferTree {
  const { crumb } = source;

  return {
    sigil,
    query: source.query,
    groups: source.groups.map((group) => ({
      title: crumb === undefined && group.title !== "" ? group.title : undefined,
      rows: group.rows.map((row) => ({
        id: row.id,
        title: row.name,
        detail: row.detail === "" ? undefined : row.detail,
        opens: row.opens === true,
        mark: suggestionMark(row.glyph, row.mark, look),
        heard: row.heard,
        ...(row.owner === undefined
          ? undefined
          : { owner: suggestionMark(row.glyph, row.owner, look) }),
        ...(row.leading === true ? { leading: true } : undefined),
      })),
    })),
    crumb:
      crumb === undefined
        ? undefined
        : { title: crumb.name, mark: suggestionMark(crumb.glyph, crumb.mark, look) },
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

export interface OfferedWord {
  readonly sigil: OfferSigil;
  readonly source: OfferSource;
}

export interface OfferBares {
  readonly mention: OfferSource | undefined;
  readonly skill: OfferSource | undefined;
}

export function useOfferTrees(current: OfferedWord | undefined, bares: OfferBares): OfferTrees {
  const colors = useColors();
  const scale = useSizeScale();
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
      current === undefined
        ? undefined
        : JSON.stringify(offerTree(current.sigil, current.source, look, colors.SELECTED)),
    [current, look, colors.SELECTED],
  );

  const { mention, skill } = bares;

  const bare = useMemo(() => {
    if (mention === undefined && skill === undefined) return undefined;

    const tree = (sigil: OfferSigil, source: OfferSource | undefined) =>
      source === undefined ? undefined : offerTree(sigil, source, look, colors.SELECTED);

    return JSON.stringify({
      mention: tree(OFFER_SIGIL.MENTION, mention),
      skill: tree(OFFER_SIGIL.SKILL, skill),
    });
  }, [mention, skill, look, colors.SELECTED]);

  return { offer, bare };
}

export function skillSource(offered: {
  readonly query: string;
  readonly commands?: readonly SlashCommand[] | undefined;
  readonly skills: readonly { readonly name: string; readonly detail?: string | undefined }[];
  readonly empty: string | undefined;
}): OfferSource {
  const commands = offered.commands ?? [];

  const commandGroup = {
    title: SLASH_GROUP.COMMANDS,
    rows: commands.map((name) => ({
      id: name,
      glyph: COMMAND_GLYPH[name],
      name: skillWord(name),
      detail: COMMAND_WORDS[name].detail,
      leading: true,
    })),
  };

  const skillGroup = {
    title: commands.length === 0 ? "" : SLASH_GROUP.SKILLS,
    rows: offered.skills.map((skill) => ({
      id: skill.name,
      glyph: GLYPH.SKILL,
      name: skillWord(skill.name),
      detail: skill.detail,
    })),
  };

  return {
    query: offered.query,
    groups: [commandGroup, skillGroup].filter((group) => group.rows.length > 0),
    empty: offered.empty,
    crumb: undefined,
  };
}

export interface OfferedPicks {
  readonly mention:
    | (OfferSource & { readonly pick: (group: string, id: string) => void })
    | undefined;
  readonly skill: (OfferSource & { readonly pick: (name: string) => void }) | undefined;
}

export interface BareMentionOffer {
  readonly suggestions: readonly MentionSuggestion[];
  readonly pick: (id: string) => void;
}

export function useBareOfferTree(offer: BareMentionOffer | undefined): string | undefined {
  const colors = useColors();
  const scale = useSizeScale();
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

  return useMemo(() => {
    if (offer === undefined || offer.suggestions.length === 0) return undefined;

    return JSON.stringify({
      items: offer.suggestions.map((row) => ({
        id: row.id,
        title: row.name,
        mark: suggestionMark(row.glyph, row.mark, look),
      })),
      ink: look.colors.TEXT,
    });
  }, [offer, look]);
}

export function offerPressed(press: OfferPress, offered: OfferedPicks): void {
  if (press.sigil === OFFER_SIGIL.SKILL) {
    const skills = offered.skill;

    if (skills !== undefined && skills.query === press.query && press.kind === OFFER_PRESS.PICK) {
      skills.pick(press.id);
    }

    return;
  }

  const mentions = offered.mention;

  if (mentions === undefined || mentions.query !== press.query) return;

  if (press.kind === OFFER_PRESS.BACK) {
    mentions.crumb?.onBack();
  } else {
    const group = mentions.groups[press.group];

    if (group !== undefined) mentions.pick(group.title, press.id);
  }
}
