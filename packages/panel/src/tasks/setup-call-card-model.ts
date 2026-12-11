import { AGENT_TOOL } from "@repo/features/agent-tools";
import { CODE_ROW, type CodeRow } from "@repo/features/code-fence";
import {
  type LooseTaskSectionIcon,
  looseTaskSectionIconSchema,
} from "@repo/features/task-section-wire";
import { SETUP_SCRIPT_TARGET } from "@repo/features/workspace-sandbox-setup-wire";
import { isRecord, isWireString, type WireRecord, type WireValue } from "@repo/wire";
import { diffLines } from "diff";
import { Array as Arr, Option, Schema } from "effect";

export const SETUP_CARD_KIND = {
  SCRIPT: "script",
  RUN_ACTION: "run-action",
} as const;

export const RUN_ACTION_CHANGE = {
  ADDED: "added",
  CHANGED: "changed",
  REMOVED: "removed",
} as const;

export type RunActionChange = (typeof RUN_ACTION_CHANGE)[keyof typeof RUN_ACTION_CHANGE];

type SetupScriptTarget = (typeof SETUP_SCRIPT_TARGET)[keyof typeof SETUP_SCRIPT_TARGET];

interface SetupScriptLine {
  readonly text: string;
  readonly row: CodeRow;
}

export interface SetupScriptCard {
  readonly kind: typeof SETUP_CARD_KIND.SCRIPT;
  readonly target: SetupScriptTarget;
  readonly repository: string | undefined;
  readonly lines: readonly SetupScriptLine[];
  readonly script: string;
  readonly refusal: string | undefined;
}

export interface SetupRunActionCard {
  readonly kind: typeof SETUP_CARD_KIND.RUN_ACTION;
  readonly change: RunActionChange;
  readonly repository: string | undefined;
  readonly label: string | undefined;
  readonly command: string | undefined;
  readonly icon: LooseTaskSectionIcon | undefined;
  readonly refusal: string | undefined;
}

export type SetupCallCard = SetupScriptCard | SetupRunActionCard;

const SETUP_SCRIPT_SKIPPED = "…";

const KEPT_CONTEXT = 2;

const MOST_DIFFED_LINES = 2000;

const REJECTED = "rejected";

const OPERATION_CHANGE: ReadonlyMap<string, RunActionChange> = new Map([
  ["add", RUN_ACTION_CHANGE.ADDED],
  ["change", RUN_ACTION_CHANGE.CHANGED],
  ["remove", RUN_ACTION_CHANGE.REMOVED],
]);

const readIcon = Schema.decodeUnknownOption(looseTaskSectionIconSchema);

function stringAt(value: WireValue | undefined, key: string): string | undefined {
  if (!isRecord(value)) return undefined;
  const field = value[key];

  return isWireString(field) ? field : undefined;
}

function recordAt(value: WireValue | undefined, key: string): WireRecord | undefined {
  if (!isRecord(value)) return undefined;
  const field = value[key];

  return isRecord(field) ? field : undefined;
}

function refusalOf(output: WireValue | undefined): string | undefined {
  return stringAt(output, "status") === REJECTED ? (stringAt(output, "reason") ?? "") : undefined;
}

function splitLines(text: string): string[] {
  return text.replace(/\n$/u, "").split("\n");
}

function diffRows(before: string, after: string): SetupScriptLine[] {
  return diffLines(before, after).flatMap((part) =>
    part.value === ""
      ? []
      : splitLines(part.value).map((text) => ({
          text,
          row: part.added ? CODE_ROW.ADDED : part.removed ? CODE_ROW.REMOVED : CODE_ROW.CONTEXT,
        })),
  );
}

function plainRows(text: string): SetupScriptLine[] {
  return splitLines(text).map((line) => ({ text: line, row: CODE_ROW.CONTEXT }));
}

function nearChanges(lines: readonly SetupScriptLine[]): boolean[] {
  const distance = lines.map(() => Number.POSITIVE_INFINITY);
  let last = Number.NEGATIVE_INFINITY;

  lines.forEach((line, at) => {
    if (line.row !== CODE_ROW.CONTEXT) last = at;
    distance[at] = at - last;
  });
  last = Number.POSITIVE_INFINITY;

  for (let at = lines.length - 1; at >= 0; at -= 1) {
    if (lines[at]?.row !== CODE_ROW.CONTEXT) last = at;
    distance[at] = Math.min(distance[at] ?? Number.POSITIVE_INFINITY, last - at);
  }

  return distance.map((each) => each <= KEPT_CONTEXT);
}

function compacted(lines: readonly SetupScriptLine[]): SetupScriptLine[] {
  if (lines.every((line) => line.row === CODE_ROW.CONTEXT)) return [...lines];
  const kept = nearChanges(lines);
  const near = (at: number) => kept[at] === true;

  return lines.flatMap((line, at) => {
    if (near(at)) return [line];

    return near(at - 1) || at === 0 ? [{ text: SETUP_SCRIPT_SKIPPED, row: CODE_ROW.CONTEXT }] : [];
  });
}

function lineCount(text: string): number {
  return text.split("\n").length;
}

function diffedRows(before: string, after: string): SetupScriptLine[] {
  if (lineCount(before) + lineCount(after) > MOST_DIFFED_LINES) return plainRows(after);

  return compacted(diffRows(before, after));
}

function scriptCard(input: WireValue | undefined, output: WireValue | undefined): SetupScriptCard {
  const refusal = refusalOf(output);
  const script = stringAt(input, "script") ?? "";
  const replaced = isRecord(output) ? output.replaced : undefined;

  return {
    kind: SETUP_CARD_KIND.SCRIPT,
    target:
      stringAt(input, "target") === SETUP_SCRIPT_TARGET.INSTALL
        ? SETUP_SCRIPT_TARGET.INSTALL
        : SETUP_SCRIPT_TARGET.SETUP,
    repository: stringAt(output, "repository"),
    lines:
      refusal !== undefined || replaced === undefined
        ? plainRows(script)
        : diffedRows(isWireString(replaced) ? replaced : "", script),
    script,
    refusal,
  };
}

function listedAction(output: WireValue | undefined): WireRecord | undefined {
  const actionId = stringAt(output, "actionId");
  const lists = isRecord(output) ? output.runActions : undefined;

  if (actionId === undefined || !Array.isArray(lists)) return undefined;

  return Arr.findFirst(
    lists.flatMap((list: WireValue) =>
      isRecord(list) && Array.isArray(list.actions) ? list.actions : [],
    ),
    (action: WireValue): action is WireRecord =>
      isRecord(action) && stringAt(action, "id") === actionId,
  ).pipe(Option.getOrUndefined);
}

function runActionCard(
  input: WireValue | undefined,
  output: WireValue | undefined,
): SetupRunActionCard {
  const edit = recordAt(input, "edit");
  const action = listedAction(output) ?? recordAt(output, "replaced") ?? edit;

  return {
    kind: SETUP_CARD_KIND.RUN_ACTION,
    change: OPERATION_CHANGE.get(stringAt(edit, "operation") ?? "") ?? RUN_ACTION_CHANGE.CHANGED,
    repository: stringAt(output, "repository"),
    label: stringAt(action, "label"),
    command: stringAt(action, "command"),
    icon: isRecord(action) ? Option.getOrUndefined(readIcon(action.icon)) : undefined,
    refusal: refusalOf(output),
  };
}

export function setupCallCard(call: {
  readonly tool: string;
  readonly input: WireValue | undefined;
  readonly output: WireValue | undefined;
}): SetupCallCard | undefined {
  if (call.output === undefined) return undefined;

  if (call.tool === AGENT_TOOL.EDIT_SANDBOX_SETUP) return scriptCard(call.input, call.output);

  if (call.tool === AGENT_TOOL.EDIT_RUN_ACTION) return runActionCard(call.input, call.output);

  return undefined;
}
