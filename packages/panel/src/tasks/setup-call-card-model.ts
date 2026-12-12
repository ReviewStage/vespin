import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  type LooseTaskSectionIcon,
  looseTaskSectionIconSchema,
} from "@repo/features/task-section-wire";
import { SETUP_SCRIPT_TARGET } from "@repo/features/workspace-sandbox-setup-wire";
import { isRecord, isWireString, type WireRecord, type WireValue } from "@repo/wire";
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

interface SetupRefusal {
  readonly line: string;
  readonly reason: string;
}

export interface SetupDiff {
  readonly name: string;
  readonly before: string;
  readonly after: string;
}

export interface SetupScriptCard {
  readonly kind: typeof SETUP_CARD_KIND.SCRIPT;
  readonly target: SetupScriptTarget;
  readonly repository: string | undefined;
  readonly diff: SetupDiff;
  readonly script: string;
  readonly refusal: SetupRefusal | undefined;
}

export interface SetupRunActionCard {
  readonly kind: typeof SETUP_CARD_KIND.RUN_ACTION;
  readonly change: RunActionChange;
  readonly repository: string | undefined;
  readonly label: string | undefined;
  readonly command: string | undefined;
  readonly icon: LooseTaskSectionIcon | undefined;
  readonly diff: SetupDiff;
  readonly refusal: SetupRefusal | undefined;
}

export type SetupCallCard = SetupScriptCard | SetupRunActionCard;

const DIFF_NAME = {
  [SETUP_SCRIPT_TARGET.INSTALL]: "install.sh",
  [SETUP_SCRIPT_TARGET.SETUP]: "setup.sh",
  RUN_ACTION: "run-action.sh",
} as const;

const MOST_DIFFED_LINES = 2000;

const REJECTED = "rejected";

const REFUSED_LINE = "Not saved.";

const SENTENCE_END = /(?<=\.)\s/u;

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

function refusalOf(output: WireValue | undefined): SetupRefusal | undefined {
  if (stringAt(output, "status") !== REJECTED) return undefined;
  const reason = stringAt(output, "reason") ?? "";
  const [first = ""] = reason.split(SENTENCE_END, 1);

  return { line: first === "" ? REFUSED_LINE : first, reason };
}

function lineCount(text: string): number {
  return text.split("\n").length;
}

function ended(text: string): string {
  return text === "" || text.endsWith("\n") ? text : `${text}\n`;
}

function diffed(name: string, before: string, after: string): SetupDiff {
  const shown = ended(after);

  if (lineCount(before) + lineCount(after) > MOST_DIFFED_LINES) {
    return { name, before: shown, after: shown };
  }

  return { name, before: ended(before), after: shown };
}

function scriptCard(input: WireValue | undefined, output: WireValue | undefined): SetupScriptCard {
  const refusal = refusalOf(output);
  const script = stringAt(input, "script") ?? "";
  const replaced = isRecord(output) ? output.replaced : undefined;

  const target =
    stringAt(input, "target") === SETUP_SCRIPT_TARGET.INSTALL
      ? SETUP_SCRIPT_TARGET.INSTALL
      : SETUP_SCRIPT_TARGET.SETUP;

  return {
    kind: SETUP_CARD_KIND.SCRIPT,
    target,
    repository: stringAt(output, "repository"),
    diff: diffed(
      DIFF_NAME[target],
      refusal !== undefined || replaced === undefined
        ? script
        : isWireString(replaced)
          ? replaced
          : "",
      script,
    ),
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
  const replaced = recordAt(output, "replaced");
  const action = listedAction(output) ?? replaced ?? edit;

  const change =
    OPERATION_CHANGE.get(stringAt(edit, "operation") ?? "") ?? RUN_ACTION_CHANGE.CHANGED;

  const refusal = refusalOf(output);
  const command = stringAt(action, "command");
  const shown = command ?? "";

  return {
    kind: SETUP_CARD_KIND.RUN_ACTION,
    change,
    repository: stringAt(output, "repository"),
    label: stringAt(action, "label"),
    command,
    icon: isRecord(action) ? Option.getOrUndefined(readIcon(action.icon)) : undefined,
    diff:
      refusal !== undefined
        ? diffed(DIFF_NAME.RUN_ACTION, shown, shown)
        : diffed(
            DIFF_NAME.RUN_ACTION,
            change === RUN_ACTION_CHANGE.ADDED ? "" : (stringAt(replaced, "command") ?? shown),
            change === RUN_ACTION_CHANGE.REMOVED ? "" : shown,
          ),
    refusal,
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
