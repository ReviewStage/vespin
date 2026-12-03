// offer-tree.ts -- what an `@` or a `/` offers as the plain tree the pill field's native list draws (`PillFieldModule.swift`'s offer list), and the presses it sends back: each row's words and mark, each group's header, a narrowed list's way back, and the inks, the tree naming the words it answers, so the field stands it on the keystroke and never acts on a row older than its words.

import { useMemo } from "react";
import { PixelRatio, useColorScheme } from "react-native";
import { useScaledSize } from "./accessibility.js";
import type { MentionCrumb, MentionSuggestionGroup } from "./composer-head.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { type PreviewLook, type PreviewNode, suggestionMark } from "./row-preview-model.js";
import { toneColor, useColors } from "./tokens/colors.js";

/** The marks that start a word the field's native list answers: an `@`'s mentions, and a `/`'s skills. */
export const OFFER_SIGIL = { MENTION: "@", SKILL: "/" } as const;

type OfferSigil = (typeof OFFER_SIGIL)[keyof typeof OFFER_SIGIL];

/** What an `@` or a `/` offers for the words after it, as the composer hands it to the field: those words, its groups, what stands where nothing is offered, and a narrowed list's way back. */
export interface OfferSource {
  readonly query: string;
  readonly groups: readonly MentionSuggestionGroup[];
  readonly empty: string | undefined;
  readonly crumb: MentionCrumb | undefined;
}

/** A glyph by its catalog's name or the system's. */
interface OfferGlyph {
  readonly asset?: string | undefined;
  readonly system?: string | undefined;
}

/** One row of the native list: its words, its mark, and whether a press narrows the list rather than naming it, which its chevron says. */
interface OfferRow {
  readonly id: string;
  readonly title: string;
  readonly detail?: string | undefined;
  readonly opens: boolean;
  readonly mark: PreviewNode;
  /** Whether it is offered for the message's first word alone, which the field leaves out of a tree it stands for a later word; none for every other row. */
  readonly leading?: true | undefined;
}

/** What the pill field's native list draws for an `@` word, as one JSON string: the words it answers, its groups, its way back, and its inks. */
interface OfferTree {
  readonly sigil: OfferSigil;
  readonly query: string;
  readonly groups: readonly {
    readonly title?: string | undefined;
    readonly rows: readonly OfferRow[];
  }[];
  /** A narrowed list's way back: its words, the kind's mark, and what VoiceOver hears it as. */
  readonly crumb?: { readonly title: string; readonly mark: PreviewNode } | undefined;
  readonly empty?: string | undefined;
  /** The glyphs its rows end and its way back leads with. */
  readonly chevron: OfferGlyph;
  readonly back: OfferGlyph;
  readonly inks: {
    readonly text: string;
    readonly muted: string;
    readonly selected: string;
  };
}

/** What the native list sends back: a row pressed, by its group's place and its id, or the way back, each with the words its tree answered. */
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

/** What a field of pills is handed to offer an `@`'s and a `/`'s lists natively: the trees, and where their presses go. */
export interface FieldOffer {
  readonly trees: OfferTrees;
  readonly onPress: (press: OfferPress) => void;
}

/** A press as the native field sends it, read; none where it names no press this side knows. */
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

/** A glyph as the native list reads it. */
function offerGlyph(glyph: Parameters<typeof glyphImage>[0]): OfferGlyph {
  const image = glyphImage(glyph);

  return "assetName" in image ? { asset: image.assetName } : { system: image.systemName };
}

/** What `source` offers as the native list's tree, its marks drawn in `look`. Note that a narrowed list's one group stands with no header, since its way back names it. */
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
        ...(row.leading === true ? { leading: true } : undefined),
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

/** The trees the native field takes, as JSON: what the word the caret ends offers, and what each bare mark offers; none where nothing is. */
export interface OfferTrees {
  readonly offer: string | undefined;
  readonly bare: string | undefined;
}

/** What the word the caret ends offers, by the mark that starts it. */
export interface OfferedWord {
  readonly sigil: OfferSigil;
  readonly source: OfferSource;
}

/** What a bare `@` and a bare `/` offer, either none where the field offers it otherwise. */
export interface OfferBares {
  readonly mention: OfferSource | undefined;
  readonly skill: OfferSource | undefined;
}

/** The trees of what the word the caret ends offers and of what each bare mark offers, as the JSON the native field takes. */
export function useOfferTrees(current: OfferedWord | undefined, bares: OfferBares): OfferTrees {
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

/** The skills a `/` offers as a native list's source: one group with no header, each skill a row by its word (`/name`), as the composer's old list and the panel's draw it, its description under it, led by the skill's glyph. */
export function skillSource(offered: {
  readonly query: string;
  readonly skills: readonly {
    readonly name: string;
    readonly word: string;
    readonly detail?: string | undefined;
  }[];
  readonly empty: string | undefined;
}): OfferSource {
  return {
    query: offered.query,
    groups:
      offered.skills.length === 0
        ? []
        : [
            {
              title: "",
              rows: offered.skills.map((skill) => ({
                id: skill.name,
                glyph: GLYPH.SKILL,
                name: skill.word,
                detail: skill.detail,
              })),
            },
          ],
    empty: offered.empty,
    crumb: undefined,
  };
}

/** What a press acts on, by the mark of the word it was pressed under: an `@`'s mentions, picked by group and id, and a `/`'s skills, picked by name. */
export interface OfferedPicks {
  readonly mention:
    | (OfferSource & { readonly pick: (group: string, id: string) => void })
    | undefined;
  readonly skill: (OfferSource & { readonly pick: (name: string) => void }) | undefined;
}

/**
 * Acts on a press the native list sent back, against what was offered for
 * the same mark and words: a mention's row by its group and id, its way
 * back, or a skill by its name. Note that a press whose words no longer
 * match what is offered is let go, since the native list holds a press
 * until a tree answering its words lands.
 */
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
