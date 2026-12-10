import { markdownTree } from "./markdown-tree.js";

interface StepFence {
  readonly code: string;
  readonly lang: string | undefined;
}

type StepPartsResult = {
  readonly say: string;
  readonly fences: readonly StepFence[];
};

export function stepParts(step: string): StepPartsResult {
  const fences = markdownTree(step).children.filter(
    (node): node is Extract<typeof node, { type: "code" }> => node.type === "code",
  );

  const ends = [
    0,
    ...fences.flatMap((fence) => [
      fence.position?.start.offset ?? 0,
      fence.position?.end.offset ?? 0,
    ]),
    step.length,
  ];

  const runs = Array.from({ length: ends.length / 2 }, (_, at) =>
    step.slice(ends[2 * at], ends[2 * at + 1]).trim(),
  );

  return {
    say: runs.filter((run) => run !== "").join("\n\n"),
    fences: fences.map((fence) => ({ code: fence.value, lang: fence.lang ?? undefined })),
  };
}
