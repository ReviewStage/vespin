import { existsSync } from "node:fs";
import path, { matchesGlob } from "node:path";

import { Schema } from "effect";

import { gitFiles } from "../shared/git-files.ts";
import { baseCommit, fileAt } from "./base-file.ts";
import { type RepositoryGuard, readText } from "./guard.ts";

const BUDGETS_FILE = "tools/oxlint/vespin/budgets.json";

const DIRECTION = { FALL: "fall", RISE: "rise" } as const;

const BudgetsSchema = Schema.Record(
  Schema.NonEmptyString,
  Schema.Struct({
    counts: Schema.NonEmptyString,
    count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    direction: Schema.Literals(Object.values(DIRECTION)),
    files: Schema.NonEmptyArray(Schema.NonEmptyString),
    except: Schema.optionalKey(Schema.NonEmptyArray(Schema.NonEmptyString)),
    pattern: Schema.optionalKey(Schema.NonEmptyString),
  }),
);

type Budgets = typeof BudgetsSchema.Type;

type Budget = Budgets[string];

const readBudgets = Schema.decodeUnknownSync(Schema.fromJsonString(BudgetsSchema));

function counted(
  root: string,
  tracked: readonly string[],
  { files, except, pattern }: Budget,
): number {
  const listed = tracked.filter(
    (file) =>
      files.some((glob) => matchesGlob(file, glob)) &&
      except?.some((glob) => matchesGlob(file, glob)) !== true,
  );
  if (pattern === undefined) return listed.length;
  const matcher = new RegExp(pattern, "gmu");
  return listed.reduce(
    (total, file) => total + [...readText(root, file).matchAll(matcher)].length,
    0,
  );
}

function wrongWay({ direction }: Budget, from: number, to: number): boolean {
  return direction === DIRECTION.FALL ? to > from : to < from;
}

export function budgetProblems(root: string, budgets: Budgets, before: Budgets): readonly string[] {
  const tracked = gitFiles(root).filter((file) => existsSync(path.join(root, file)));
  return Object.entries(budgets).flatMap(([name, budget]) => {
    const problems: string[] = [];
    const held = counted(root, tracked, budget);
    if (wrongWay(budget, budget.count, held)) {
      problems.push(
        `${name} (${budget.counts}) is ${held}, and its budget of ${budget.count} may only ${budget.direction}: change the code, not the number`,
      );
    } else if (held !== budget.count) {
      problems.push(
        `${name} (${budget.counts}) is ${held}, and ${BUDGETS_FILE} says ${budget.count}: set it to ${held}`,
      );
    }
    const stood = before[name];
    if (stood !== undefined && wrongWay(stood, stood.count, budget.count)) {
      problems.push(
        `${BUDGETS_FILE} moves ${name} from ${stood.count} to ${budget.count}, and it may only ${stood.direction}`,
      );
    }
    return problems;
  });
}

function baseBudgets(root: string): Budgets {
  const base = baseCommit("BUDGETS_BASE", root);
  const before = base === undefined ? undefined : fileAt(root, base, BUDGETS_FILE);
  return before === undefined ? {} : readBudgets(before);
}

export const budgetsGuard: RepositoryGuard = {
  holds: `each count in ${BUDGETS_FILE} is what the code holds today, and moves only in its direction`,
  problems: async (root) =>
    budgetProblems(root, readBudgets(readText(root, BUDGETS_FILE)), baseBudgets(root)),
};
