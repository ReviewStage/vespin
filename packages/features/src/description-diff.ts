import { diffArrays } from "diff";

const MAX_READ_TOKENS = 4_000;

const SIMILAR_ENOUGH = 0.5;

const TOKEN =
  /!\[(?:\\.|[^\]\\\n]){0,1000}\]\((?:\\.|\([^()\s]{0,2000}\)|[^()\\\n]){0,2000}\)|\n|[^\S\n]|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu;

const LINE = /[^\n]*\n|[^\n]+/gu;

const INK = /\S/gu;

function tokens(words: string): readonly string[] {
  return words.match(TOKEN) ?? [];
}

function lines(words: string): readonly string[] {
  return words.match(LINE) ?? [];
}

function inked(words: string): number {
  return words.match(INK)?.length ?? 0;
}

export interface WordChange {
  readonly words: string;
  readonly added: boolean;
  readonly removed: boolean;
}

type Run =
  | { readonly same: true; readonly words: string }
  | { readonly same: false; readonly struck: string; readonly written: string };

function heavier(run: Run): number {
  return run.same ? 0 : Math.max(run.struck.length, run.written.length);
}

function joined(runs: readonly Run[]): Run[] {
  const out: Run[] = [];

  for (const run of runs) {
    const last = out.at(-1);

    if (last === undefined || last.same !== run.same) {
      out.push(run);
      continue;
    }

    out[out.length - 1] =
      last.same && run.same
        ? { same: true, words: last.words + run.words }
        : !last.same && !run.same
          ? { same: false, struck: last.struck + run.struck, written: last.written + run.written }
          : run;
  }

  return out;
}

function absorbed(runs: readonly Run[]): Run[] {
  let current = joined(runs);

  for (;;) {
    const at = current.findIndex((run, index) => {
      const before = current[index - 1];
      const after = current[index + 1];

      if (!run.same || before === undefined || after === undefined) return false;

      return run.words.length <= Math.min(heavier(before), heavier(after));
    });

    const run = current[at];

    if (run === undefined || !run.same) return current;

    current = joined([
      ...current.slice(0, at),
      { same: false, struck: run.words, written: run.words },
      ...current.slice(at + 1),
    ]);
  }
}

interface Budget {
  left: number;
}

function wordRuns(old: string, next: string, budget: Budget): Run[] | undefined {
  if (budget.left <= 0) return undefined;

  const changes = diffArrays([...tokens(old)], [...tokens(next)], {
    maxEditLength: budget.left,
  });

  if (changes === undefined) {
    budget.left = 0;

    return undefined;
  }

  budget.left -= changes.reduce(
    (spent, change) => spent + (change.added || change.removed ? change.value.length : 0),
    0,
  );

  return absorbed(
    changes.map((change): Run => {
      const words = change.value.join("");

      if (change.added) return { same: false, struck: "", written: words };

      return change.removed ? { same: false, struck: words, written: "" } : { same: true, words };
    }),
  );
}

function similar(runs: readonly Run[], old: string, next: string): boolean {
  const kept = runs.reduce((total, run) => total + (run.same ? inked(run.words) : 0), 0);
  const whole = inked(old) + inked(next);

  return whole === 0 || (2 * kept) / whole >= SIMILAR_ENOUGH;
}

function block(old: string, next: string): Run {
  const struck = old !== "" && next !== "" && !old.endsWith("\n") ? `${old}\n` : old;

  return { same: false, struck, written: next };
}

function lineRuns(old: string, next: string, budget: Budget): Run[] {
  if (old === "" || next === "") return [block(old, next)];

  const runs = wordRuns(old, next, budget);

  return runs !== undefined && similar(runs, old, next) ? runs : [block(old, next)];
}

function hunkRuns(struck: readonly string[], written: readonly string[], budget: Budget): Run[] {
  if (struck.length === written.length) {
    return struck.flatMap((line, at) => lineRuns(line, written[at] ?? "", budget));
  }

  return lineRuns(struck.join(""), written.join(""), budget);
}

function unterminated(line: string): string {
  return line.endsWith("\n") ? line.slice(0, -1) : line;
}

function keptLine(old: string, next: string): Run[] {
  if (old === next) return [{ same: true, words: old }];

  return [
    { same: true, words: unterminated(old) },
    {
      same: false,
      struck: old.endsWith("\n") ? "\n" : "",
      written: next.endsWith("\n") ? "\n" : "",
    },
  ];
}

function textRuns(old: string, next: string): Run[] {
  const oldLines = lines(old);
  const nextLines = lines(next);

  const changes = diffArrays([...oldLines], [...nextLines], {
    maxEditLength: MAX_READ_TOKENS,
    comparator: (left, right) => unterminated(left) === unterminated(right),
  });

  if (changes === undefined) return [block(old, next)];

  const budget: Budget = { left: MAX_READ_TOKENS };
  const runs: Run[] = [];
  let atOld = 0;
  let atNext = 0;
  let struck: string[] = [];
  let written: string[] = [];

  const settle = () => {
    if (struck.length > 0 || written.length > 0) runs.push(...hunkRuns(struck, written, budget));
    struck = [];
    written = [];
  };

  for (const change of changes) {
    const count = change.value.length;

    if (change.removed) {
      struck = [...struck, ...oldLines.slice(atOld, atOld + count)];
      atOld += count;
    } else if (change.added) {
      written = [...written, ...nextLines.slice(atNext, atNext + count)];
      atNext += count;
    } else {
      settle();

      for (let at = 0; at < count; at += 1) {
        runs.push(...keptLine(oldLines[atOld + at] ?? "", nextLines[atNext + at] ?? ""));
      }

      atOld += count;
      atNext += count;
    }
  }

  settle();

  return joined(runs);
}

export function wordChanges(old: string, next: string): readonly WordChange[] {
  if (old === next) return old === "" ? [] : [{ words: old, added: false, removed: false }];

  return textRuns(old, next).flatMap((run): WordChange[] => {
    if (run.same) return [{ words: run.words, added: false, removed: false }];

    return [
      { words: run.struck, added: false, removed: true },
      { words: run.written, added: true, removed: false },
    ].filter((change) => change.words !== "");
  });
}
