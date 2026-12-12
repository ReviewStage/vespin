import { diffArrays } from "diff";
import type { Nodes } from "mdast";
import { type WordChange, wordChanges } from "./description-diff.js";
import { type DescriptionSection, descriptionSections } from "./description-sections.js";
import { VERSION_CHANGE, type VersionChange } from "./description-version-change.js";
import { markdownTree } from "./markdown-tree.js";
import type { Description } from "./task-wire.js";
import { withoutTrailingNewlines } from "./trailing-newlines.js";

const VERSION_MARK = {
  INSERTED: "inserted",
  DELETED: "deleted",
} as const;

interface VersionMark {
  readonly from: number;
  readonly to: number;
  readonly kind: (typeof VERSION_MARK)[keyof typeof VERSION_MARK];
}

type SectionWords = Pick<DescriptionSection, "heading" | "text">;

export interface VersionUnit {
  readonly key: string;
  readonly words: string;
  readonly plain: string;
  readonly change: VersionChange;
  readonly marks: readonly VersionMark[];
}

export interface VersionDiff {
  readonly units: readonly VersionUnit[];
  readonly changed: boolean;
}

const LONE_SPACE = /^[^\S\n]+$/u;

const BLOCK_OPENING = /^[^\S\n]*(?:[-*+]\s|\d{1,9}[.)]\s|#{1,6}\s|>|\|)/u;

const LIST_OPENING = /^[^\S\n]*(?:[-*+]|\d{1,9}[.)])\s/u;

function betweenStruckAndWritten(struck: string, written: string): string {
  const blocks = BLOCK_OPENING.test(struck) || BLOCK_OPENING.test(written) || struck.includes("\n");

  if (!blocks) return "";

  const needed = LIST_OPENING.test(struck) && LIST_OPENING.test(written) ? 1 : 2;

  const present =
    struck.length -
    withoutTrailingNewlines(struck).length +
    (written.length - written.replace(/^\n+/u, "").length);

  return "\n".repeat(Math.max(0, needed - present));
}

function readerRuns(changes: readonly WordChange[]): readonly WordChange[] {
  const runs: WordChange[] = [];
  let struck = "";
  let written = "";

  const settle = () => {
    if (struck !== "") {
      runs.push({ words: struck, added: false, removed: true });
      const between = written === "" ? "" : betweenStruckAndWritten(struck, written);

      if (between !== "") runs.push({ words: between, added: false, removed: false });
    }

    if (written !== "") runs.push({ words: written, added: true, removed: false });
    struck = "";
    written = "";
  };

  changes.forEach((change, at) => {
    const next = changes[at + 1];

    const between =
      !change.added &&
      !change.removed &&
      LONE_SPACE.test(change.words) &&
      (struck !== "" || written !== "");

    if (between && next !== undefined && (next.added || next.removed)) {
      struck += change.words;
      written += change.words;

      return;
    }

    if (change.removed) struck += change.words;
    else if (change.added) written += change.words;
    else {
      settle();
      runs.push(change);
    }
  });
  settle();

  return runs;
}

function pairedUnit(base: string, shown: SectionWords): VersionUnit {
  const key = shown.heading;

  if (base === shown.text) {
    return { key, words: shown.text, plain: shown.text, change: VERSION_CHANGE.SAME, marks: [] };
  }

  let words = "";
  const marks: VersionMark[] = [];

  for (const change of readerRuns(wordChanges(base, shown.text))) {
    const from = words.length;
    words += change.words;

    if (change.added) marks.push({ from, to: words.length, kind: VERSION_MARK.INSERTED });

    if (change.removed) marks.push({ from, to: words.length, kind: VERSION_MARK.DELETED });
  }

  const change = marks.length === 0 ? VERSION_CHANGE.SAME : VERSION_CHANGE.CHANGED;

  return { key, words, plain: shown.text, change, marks };
}

function loneUnit(
  section: SectionWords,
  change: typeof VERSION_CHANGE.ADDED | typeof VERSION_CHANGE.REMOVED,
) {
  return {
    key: section.heading,
    words: section.text,
    plain: section.text,
    change,
    marks: [],
  } satisfies VersionUnit;
}

function unitsAgainst(
  base: readonly SectionWords[],
  shown: readonly SectionWords[],
): VersionUnit[] {
  const headingOf = (section: SectionWords) => section.heading;
  const runs = diffArrays(base.map(headingOf), shown.map(headingOf));
  const units: VersionUnit[] = [];
  let atBase = 0;
  let atShown = 0;
  let struck: SectionWords[] = [];

  const settle = (written: readonly SectionWords[]) => {
    const paired = Math.min(struck.length, written.length);
    written.slice(0, paired).forEach((section, at) => {
      units.push(pairedUnit(struck[at]?.text ?? "", section));
    });

    for (const gone of struck.slice(paired)) units.push(loneUnit(gone, VERSION_CHANGE.REMOVED));

    for (const added of written.slice(paired)) units.push(loneUnit(added, VERSION_CHANGE.ADDED));
    struck = [];
  };

  for (const run of runs) {
    const count = run.value.length;

    if (run.removed) {
      struck = [...struck, ...base.slice(atBase, atBase + count)];
      atBase += count;
      continue;
    }

    const taken = shown.slice(atShown, atShown + count);
    atShown += count;

    if (run.added) {
      settle(taken);
      continue;
    }

    settle([]);
    taken.forEach((section, at) => {
      units.push(pairedUnit(base[atBase + at]?.text ?? "", section));
    });
    atBase += count;
  }

  settle([]);

  return units;
}

function definitionsOf(body: string): string {
  if (!body.includes("]:")) return "";
  const found: string[] = [];

  const walk = (node: Nodes) => {
    const from = node.position?.start.offset;
    const to = node.position?.end.offset;

    if (node.type === "definition" && from !== undefined && to !== undefined) {
      found.push(body.slice(from, to));
    }

    if ("children" in node) for (const child of node.children) walk(child);
  };

  walk(markdownTree(body));

  return found.join("\n");
}

function withDefinitions(unit: VersionUnit, definitions: string): VersionUnit {
  return definitions === "" ? unit : { ...unit, plain: `${unit.plain}\n\n${definitions}` };
}

export function versionDiff(base: Description | null, shown: Description): VersionDiff {
  const sectionsOf = (document: Description) => descriptionSections(document.body);

  const units =
    base === null
      ? sectionsOf(shown).map((section) => pairedUnit(section.text, section))
      : unitsAgainst(sectionsOf(base), sectionsOf(shown));

  const changed = units.some((unit) => unit.change !== VERSION_CHANGE.SAME);
  const shownDefinitions = definitionsOf(shown.body);
  const baseDefinitions = base === null ? "" : definitionsOf(base.body);

  return {
    units: units.map((unit) =>
      withDefinitions(
        unit,
        unit.change === VERSION_CHANGE.REMOVED ? baseDefinitions : shownDefinitions,
      ),
    ),
    changed,
  };
}

export interface ChangedSection {
  readonly unit: number;
  readonly heading: string;
  readonly change: Exclude<VersionChange, typeof VERSION_CHANGE.SAME>;
}

export function changedSections(diff: VersionDiff, first: boolean): readonly ChangedSection[] {
  return diff.units.flatMap((unit, at): ChangedSection[] => {
    const change = first ? VERSION_CHANGE.ADDED : unit.change;

    if (change === VERSION_CHANGE.SAME) return [];

    return [{ unit: at, heading: unit.key, change }];
  });
}
