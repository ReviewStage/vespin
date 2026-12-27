import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  SURFACE_KIND,
  SURFACE_PLACEHOLDER,
  SURFACE_SOURCE,
} from "../../packages/features/src/surface-open.js";

const KINDS = [
  SURFACE_KIND.CHAT,
  SURFACE_KIND.THREAD,
  SURFACE_KIND.TRANSCRIPT,
  SURFACE_KIND.TASK,
] as const;

const PUSH_BUDGET_MS = 50;

const CONTENT_BUDGET_MS = 100;

interface OpenMark {
  readonly kind: string;
  readonly source: string;
  readonly cold: boolean;
  readonly push_ms?: number;
  readonly content_ms?: number;
  readonly placeholder?: string;
}

function median(values: readonly number[]): number | null {
  const sorted = [...values].sort((left, right) => left - right);

  const upper = sorted[Math.floor(sorted.length / 2)];
  const lower = sorted[Math.ceil(sorted.length / 2) - 1];

  return upper === undefined || lower === undefined ? null : (lower + upper) / 2;
}

function times(opens: readonly OpenMark[]) {
  return {
    opens: opens.length,
    push_ms: median(opens.flatMap((open) => open.push_ms ?? [])),
    content_ms: median(opens.flatMap((open) => open.content_ms ?? [])),
  };
}

function kindOf(kind: string, marks: readonly OpenMark[]) {
  const opens = marks.filter((open) => open.kind === kind);

  return {
    kind,
    cold: times(opens.filter((open) => open.cold)),
    warm: times(opens.filter((open) => !open.cold)),
    held: opens.filter((open) => open.source !== SURFACE_SOURCE.NETWORK).length,
    placeholders: opens.filter(
      (open) => open.placeholder !== undefined && open.placeholder !== SURFACE_PLACEHOLDER.NONE,
    ).length,
    unpushed: opens.filter((open) => open.push_ms === undefined).length,
    undrawn: opens.filter((open) => open.content_ms === undefined).length,
  };
}

type KindTimes = ReturnType<typeof kindOf>;

function misses({ kind, cold, warm, ...counts }: KindTimes, rounds: number): readonly string[] {
  const opens = cold.opens + warm.opens;

  if (warm.opens === 0) return [`${kind}: no warm open was timed`];
  const { push_ms: push, content_ms: content } = warm;

  return [
    ...(opens < rounds ? [`${kind}: timed ${opens} of ${rounds} opens`] : []),
    ...(push !== null && push >= PUSH_BUDGET_MS
      ? [`${kind}: tap to push ${push} ms, budget under ${PUSH_BUDGET_MS} ms`]
      : []),
    ...(content !== null && content >= CONTENT_BUDGET_MS
      ? [`${kind}: tap to content ${content} ms, budget under ${CONTENT_BUDGET_MS} ms`]
      : []),
    ...(counts.placeholders > 0
      ? [`${kind}: ${counts.placeholders} opens drew a placeholder first`]
      : []),
    ...(counts.unpushed > 0 ? [`${kind}: ${counts.unpushed} opens timed no push`] : []),
    ...(counts.undrawn > 0 ? [`${kind}: ${counts.undrawn} opens drew no content`] : []),
    ...(counts.held < opens ? [`${kind}: ${opens - counts.held} opens held nothing`] : []),
  ];
}

function main(): void {
  const [directory, named] = process.argv.slice(2);
  const rounds = Number(named);

  if (directory === undefined || !Number.isInteger(rounds) || rounds < 1) {
    process.stderr.write("usage: opens.ts <lane directory> <rounds>\n");
    process.exit(2);
  }

  // SAFETY: the file is the app's own, written as this shape by the build the lane ran (`rig-opens.ts`).
  const marks = JSON.parse(readFileSync(join(directory, "opens.json"), "utf8")) as OpenMark[];
  const kinds = KINDS.map((kind) => kindOf(kind, marks));
  const missed = kinds.flatMap((kind) => misses(kind, rounds));

  const rows = kinds.map(
    ({ kind, cold, warm, held, placeholders }) =>
      `| ${[kind, warm.push_ms ?? "–", warm.content_ms ?? "–", cold.push_ms ?? "–", cold.content_ms ?? "–", `${held} of ${cold.opens + warm.opens}`, placeholders].join(" | ")} |`,
  );

  const written = [
    "| Surface | Tap → push, warm median (ms) | Tap → content, warm median (ms) | Push, cold | Content, cold | Held | Placeholders |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
    missed.length === 0 ? "Within budget." : missed.map((miss) => `- ${miss}`).join("\n"),
    "",
  ].join("\n");

  writeFileSync(
    join(directory, "navigation.json"),
    `${JSON.stringify({ kinds, missed }, null, 2)}\n`,
  );
  writeFileSync(join(directory, "navigation.md"), written);
  process.stdout.write(written);
  process.exit(missed.length === 0 ? 0 : 1);
}

main();
