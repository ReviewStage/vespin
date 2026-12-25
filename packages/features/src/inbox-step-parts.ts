import { markdownTree } from "./markdown-tree.js";

export const STEP_PART = { WORDS: "words", FENCE: "fence" } as const;

export type StepPart =
  | { readonly kind: typeof STEP_PART.WORDS; readonly words: string }
  | {
      readonly kind: typeof STEP_PART.FENCE;
      readonly code: string;
      readonly lang: string | undefined;
    };

type StepPartsResult = {
  readonly lead: string | undefined;
  readonly rest: readonly StepPart[];
};

function wordsPart(run: string): readonly StepPart[] {
  const words = run.trim();

  return words === "" ? [] : [{ kind: STEP_PART.WORDS, words }];
}

export function stepParts(step: string): StepPartsResult {
  const parts: StepPart[] = [];
  let read = 0;

  for (const node of markdownTree(step).children) {
    if (node.type !== "code") continue;
    parts.push(...wordsPart(step.slice(read, node.position?.start.offset)));
    parts.push({ kind: STEP_PART.FENCE, code: node.value, lang: node.lang ?? undefined });
    read = node.position?.end.offset ?? step.length;
  }

  parts.push(...wordsPart(step.slice(read)));
  const [first, ...rest] = parts;

  return first?.kind === STEP_PART.WORDS
    ? { lead: first.words, rest }
    : { lead: undefined, rest: parts };
}
