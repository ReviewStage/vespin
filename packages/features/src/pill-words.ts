import {
  escapedLiteralMarkers,
  escapedMarkers,
  type FileMarkerToken,
  fileMarker,
  fileMarkers,
} from "./file-marker.js";
import { mentionMarkdownLink } from "./link-grammar.js";
import { mentionLinksIn, mentionName } from "./mention-link.js";

export const PILL_KIND = {
  MENTION: "mention",
  FILE: "file",
} as const;

export type Pill =
  | {
      readonly kind: typeof PILL_KIND.MENTION;
      readonly name: string;
      readonly target: string;
      readonly markdown: string;
    }
  | {
      readonly kind: typeof PILL_KIND.FILE;
      readonly name: string;
      readonly markdown: string;
    };

export const PILL_RUN = {
  WORDS: "words",
  PILL: "pill",
} as const;

export type PillRun =
  | { readonly kind: typeof PILL_RUN.WORDS; readonly text: string }
  | { readonly kind: typeof PILL_RUN.PILL; readonly pill: Pill };

interface PlacedPill {
  readonly start: number;
  readonly end: number;
  readonly pill: Pill;
}

type WrittenRun =
  | { readonly kind: typeof PILL_RUN.WORDS; readonly text: string }
  | { readonly kind: typeof PILL_RUN.PILL; readonly pill: Pick<Pill, "markdown"> };

export function mentionPill(name: string, target: string): Pill {
  return { kind: PILL_KIND.MENTION, name, target, markdown: mentionMarkdownLink(name, target) };
}

export function filePill(name: string): Pill {
  return { kind: PILL_KIND.FILE, name, markdown: fileMarker(name) };
}

function placedPills(markdown: string, files: ReadonlySet<string>): readonly PlacedPill[] {
  const mentions = mentionLinksIn(markdown).map(
    ({ start, end, label, target }): PlacedPill => ({
      start,
      end,
      pill: {
        kind: PILL_KIND.MENTION,
        name: mentionName(label),
        target,
        markdown: markdown.slice(start, end),
      },
    }),
  );

  const markers = fileMarkers(markdown)
    .filter((marker) => files.has(marker.name))
    .filter(
      (marker) => !mentions.some((each) => marker.start < each.end && marker.end > each.start),
    )
    .map(
      ({ start, end, name }): PlacedPill => ({
        start,
        end,
        pill: { kind: PILL_KIND.FILE, name, markdown: markdown.slice(start, end) },
      }),
    );

  return [...mentions, ...markers].sort((first, second) => first.start - second.start);
}

function readRuns(
  markdown: string,
  pills: readonly PlacedPill[],
  typed: readonly FileMarkerToken[],
): readonly PillRun[] {
  const runs: PillRun[] = [];
  let at = 0;

  const words = (text: string) => {
    const last = runs.at(-1);

    if (text === "") return;

    if (last?.kind === PILL_RUN.WORDS) runs[runs.length - 1] = { ...last, text: last.text + text };
    else runs.push({ kind: PILL_RUN.WORDS, text });
  };

  const places = [
    ...pills.map((placed) => ({ ...placed, typed: false })),
    ...typed.map((place) => ({ ...place, typed: true })),
  ].sort((first, second) => first.start - second.start);

  for (const place of places) {
    words(markdown.slice(at, place.start));

    if ("pill" in place) runs.push({ kind: PILL_RUN.PILL, pill: place.pill });
    else words(markdown.slice(place.start + 1, place.end));
    at = place.end;
  }

  words(markdown.slice(at));

  return runs;
}

export function pillRuns(markdown: string, files: ReadonlySet<string>): readonly PillRun[] {
  return readRuns(markdown, placedPills(markdown, files), []);
}

export function typedPillRuns(markdown: string, files: ReadonlySet<string>): readonly PillRun[] {
  const pills = placedPills(markdown, files);

  const typed = escapedMarkers(markdown).filter(
    (marker) => !pills.some((each) => marker.start < each.end && marker.end > each.start),
  );

  return readRuns(markdown, pills, typed);
}

function runsMarkdown(runs: readonly WrittenRun[]): string {
  return runs.map((run) => (run.kind === PILL_RUN.WORDS ? run.text : run.pill.markdown)).join("");
}

export function typedRunsMarkdown(runs: readonly WrittenRun[]): string {
  if (runs.length === 0) return "";

  if (runs.length === 1 && runs[0]?.kind === PILL_RUN.WORDS && !runs[0].text.includes("[")) {
    return runs[0].text;
  }

  const typed: Pick<FileMarkerToken, "start" | "end">[] = [];
  let at = 0;

  for (const run of runs) {
    const length = run.kind === PILL_RUN.WORDS ? run.text.length : run.pill.markdown.length;

    if (run.kind === PILL_RUN.WORDS) typed.push({ start: at, end: at + length });
    at += length;
  }

  return escapedLiteralMarkers(runsMarkdown(runs), (place) =>
    typed.some((words) => place >= words.start && place < words.end),
  );
}
