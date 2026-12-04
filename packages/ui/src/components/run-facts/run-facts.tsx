// run-facts.tsx -- Who asked for a run, where it runs, and whose plan pays, as one line.
import { Fragment, type ReactNode } from "react";
import { ICON_SIZE } from "../../icons/icon-size.js";
import { ReplayMask, ReplayUnmask } from "../../session-replay-marks.js";
import { GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { HOVER_CARD_ROW_LOOK, HoverCardRow } from "../hover-card/hover-card.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";

export const RUN_FACT = {
  ASKER: "asker",
  PLACE: "place",
  PAYER: "payer",
} as const;

export type RunFactKind = (typeof RUN_FACT)[keyof typeof RUN_FACT];

export const RUN_FACTS_LOOK = {
  LINE: "line",
  INLINE: "inline",
  CARD: "card",
} as const;

export type RunFactsLook = (typeof RUN_FACTS_LOOK)[keyof typeof RUN_FACTS_LOOK];

// Note that `said` is the app's own words, drawn unmasked in a session replay, and `name` is a person's, an agent's, a machine's, or a plan's, drawn masked.
export type RunFactWord = { readonly said: string } | { readonly name: ReactNode };

export interface RunFact {
  readonly kind: RunFactKind;
  readonly glyph?: ReactNode;
  readonly words: readonly RunFactWord[];
}

const HEARD = {
  [RUN_FACT.ASKER]: "Asked by",
  [RUN_FACT.PLACE]: "Runs",
  [RUN_FACT.PAYER]: "Paid",
} as const satisfies Record<RunFactKind, string>;

const SEPARATOR = " · ";

const ORDER: readonly RunFactKind[] = [RUN_FACT.ASKER, RUN_FACT.PLACE, RUN_FACT.PAYER];

const LINE =
  "ui-run-facts m-0 flex min-w-0 flex-wrap items-center gap-x-0 gap-y-0.5 text-caption text-muted-foreground wrap-anywhere";

const INLINE =
  "ui-run-facts inline-flex min-w-0 items-center align-middle text-caption text-muted-foreground";

const FACT = "ui-run-fact inline-flex min-w-0 items-center gap-icon-gap whitespace-pre-wrap";

const SEPARATOR_CLASS = "ui-run-facts-separator whitespace-pre";

function FactWords({ words }: { words: readonly RunFactWord[] }): React.JSX.Element {
  return (
    <span className="min-w-0">
      {words.map((word, at) =>
        "said" in word ? (
          <ReplayUnmask key={at}>{word.said}</ReplayUnmask>
        ) : (
          <ReplayMask key={at}>{word.name}</ReplayMask>
        ),
      )}
    </span>
  );
}

// Note that a hover card's row opens a line of its own, so its first word takes a capital the same words keep lowercase inside a line.
function leading(words: readonly RunFactWord[]): readonly RunFactWord[] {
  const [first, ...rest] = words;

  if (first === undefined || !("said" in first)) return words;

  return [{ said: `${first.said.charAt(0).toUpperCase()}${first.said.slice(1)}` }, ...rest];
}

function FactGlyph({ glyph }: { glyph: ReactNode }): React.JSX.Element | null {
  if (glyph === undefined) return null;

  return (
    <GlyphSlot ink={GLYPH_INK.INHERIT} size={ICON_SIZE.SMALL}>
      {glyph}
    </GlyphSlot>
  );
}

function ordered(facts: readonly RunFact[]): readonly RunFact[] {
  return ORDER.flatMap((kind) => facts.filter((fact) => fact.kind === kind));
}

function heard(kind: RunFactKind): React.JSX.Element {
  return (
    <ReplayUnmask>
      <VisuallyHidden>{`${HEARD[kind]}: `}</VisuallyHidden>
    </ReplayUnmask>
  );
}

function joined(shown: readonly RunFact[]): React.JSX.Element[] {
  return shown.map((fact, at) => (
    <Fragment key={fact.kind}>
      {at === 0 ? null : (
        <span className={SEPARATOR_CLASS} aria-hidden="true">
          {SEPARATOR}
        </span>
      )}
      <span className={FACT} data-run-fact={fact.kind}>
        <FactGlyph glyph={fact.glyph} />
        {heard(fact.kind)}
        <FactWords words={fact.words} />
      </span>
    </Fragment>
  ));
}

// Design: a run is told the same three ways wherever it stands, asker first, then its place, then its payer, so a reader learns one order. A line joins them with dots; inline, they sit in a row's own line of words; a hover card gives each its own row.
export function RunFacts({
  facts,
  look = RUN_FACTS_LOOK.LINE,
}: {
  facts: readonly RunFact[];
  look?: RunFactsLook;
}): React.JSX.Element | null {
  const shown = ordered(facts);

  if (shown.length === 0) return null;

  if (look === RUN_FACTS_LOOK.CARD) {
    return (
      <>
        {shown.map((fact) => (
          <HoverCardRow
            key={fact.kind}
            look={HOVER_CARD_ROW_LOOK.DETAIL}
            glyph={fact.glyph}
            label={
              <span data-run-fact={fact.kind}>
                {heard(fact.kind)}
                <FactWords words={leading(fact.words)} />
              </span>
            }
          />
        ))}
      </>
    );
  }

  if (look === RUN_FACTS_LOOK.INLINE) {
    return (
      <span className={INLINE} data-run-facts="">
        {joined(shown)}
      </span>
    );
  }

  return (
    <p className={LINE} data-run-facts="">
      {joined(shown)}
    </p>
  );
}
