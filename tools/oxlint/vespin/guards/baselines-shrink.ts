import { Schema } from "effect";

import { readArrowKeys } from "../shared/arrow-key-guard.ts";
import type { Baseline } from "../shared/baseline.ts";
import { HOST_READ_BASELINE_FILE } from "../shared/host-read-guard.ts";
import { readPluginFile } from "../shared/repository-path.ts";
import { parseRetiredFile, RETIRED_FILES } from "../shared/retired.ts";
import { STYLE_RULE_IDS, STYLE_RULES } from "../shared/style-guard.ts";
import { grownSinceBase, type Ratchet, readCounts } from "./base-file.ts";
import type { RepositoryGuard } from "./guard.ts";

const readNames = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Record(Schema.NonEmptyString, Schema.Array(Schema.NonEmptyString))),
);

function namedRows(text: string): Baseline {
  return Object.fromEntries(
    Object.entries(readNames(text)).flatMap(([file, names]) =>
      names.map((name) => [`${file} → ${name}`, 1]),
    ),
  );
}

function retiredRows(text: string): Baseline {
  return Object.fromEntries(
    parseRetiredFile("", text).flatMap(({ kind, name, baseline }) =>
      Object.entries(baseline).map(([file, count]) => [`${file} (${kind} ${name})`, count]),
    ),
  );
}

export const RATCHETED: readonly Omit<Ratchet, "variable">[] = [
  {
    name: "kept-storage-baseline.json",
    counted: "touch(es) of the window's storage",
    remedy: "keep the view choice through useKept instead",
  },
  {
    name: "write-mutation-baseline.json",
    counted: "write(s) outside a mutation",
    remedy: "send the write through useMutation instead",
  },
  {
    name: "press-listener-baseline.json",
    counted: "press listener(s) on the document or window",
    remedy: "use onPressAway or usePressAway from @repo/ui instead",
  },
  {
    name: "lucide-baseline.json",
    counted: "lucide-react import(s)",
    remedy: "import icons from @repo/ui/icons instead",
  },
  {
    name: HOST_READ_BASELINE_FILE,
    counted: "read(s) outside a live read's query",
    remedy: "read through a live read's query instead",
  },
  {
    name: "arrow-keys.json",
    counted: "hand-written arrow key(s)",
    remedy: "step the list with useRovingKeys and List instead",
    rowsIn: (text) => readArrowKeys(text).baseline,
  },
  {
    name: "positional-scope-baseline.json",
    counted: "positional scope(s)",
    remedy: "take the viewer's ScopedDatabase handle instead",
    rowsIn: namedRows,
  },
  {
    name: "import-cycle-baseline.json",
    counted: "import cycle edge(s)",
    remedy: "move what the import needs into a module of its own instead",
    rowsIn: namedRows,
  },
  ...STYLE_RULE_IDS.filter((rule) => STYLE_RULES[rule].backlog).map((rule) => ({
    name: `style-baselines/${rule}.json`,
    counted: `${rule} violation(s)`,
    remedy: STYLE_RULES[rule].fix,
  })),
  ...RETIRED_FILES.map((file) => ({
    name: `retired/${file}`,
    counted: "retired use(s)",
    remedy: "use what the file's `instead` names",
    rowsIn: retiredRows,
  })),
];

async function grownProblems(root: string): Promise<readonly string[]> {
  return RATCHETED.flatMap((ratchet) =>
    grownSinceBase(root, (ratchet.rowsIn ?? readCounts)(readPluginFile(ratchet.name)), {
      ...ratchet,
      variable: "LINT_BASELINES_BASE",
    }),
  );
}

export const baselinesShrinkGuard: RepositoryGuard = {
  holds: "every lint baseline only shrinks against the commit it builds on",
  problems: grownProblems,
};
