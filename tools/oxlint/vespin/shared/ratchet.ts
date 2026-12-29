import type { ESTree } from "@oxlint/plugins";

import { type Baseline, baselineProblems } from "./baseline.ts";

interface Place<MessageId extends string> {
  readonly node: ESTree.Node;
  readonly messageId: MessageId;
  readonly data: Record<string, string>;
}

type Report<MessageId extends string> = (place: Place<MessageId | "staleBaseline">) => void;

export function staleBaselineMessage(baselineFile: string): string {
  return `This file holds {{found}} of these, fewer than \`tools/oxlint/vespin/${baselineFile}\` allows ({{expected}}). Lower its count to {{found}}, or delete the row at 0.`;
}

export function reportRatchet<MessageId extends string>(
  report: Report<MessageId>,
  program: ESTree.Node,
  file: string,
  places: readonly Place<MessageId>[],
  baseline: Baseline,
): void {
  const expected = baseline[file] ?? 0;
  const counts = new Map([[file, places.length]]);

  for (const { grew } of baselineProblems(
    counts,
    expected === 0 ? {} : { [file]: expected },
    true,
  )) {
    if (grew) {
      for (const place of places.slice(expected)) report(place);
    } else {
      report({
        node: program,
        messageId: "staleBaseline",
        data: { found: String(places.length), expected: String(expected) },
      });
    }
  }
}
