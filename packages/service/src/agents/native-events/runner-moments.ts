import {
  RUNNER_END,
  RUNNER_EVENT,
  RUNNER_KEPT_PICTURE_KEY,
  type RunnerEnd,
} from "@repo/agent-runner/protocol";
import { AGENT_TOOL, WORKSPACE_MCP_WATCHED_META } from "@repo/features/agent-tools";
import { type KeptPicture, keptPictureSchema } from "@repo/features/conversation-picture-wire";
import { redactCredentials } from "@repo/features/credential-redaction";
import { TurnFilesSummarySchema, type TurnFilesSummaryView } from "@repo/features/turn-files-wire";
import {
  TOOL_CALL_SETTLEMENT,
  type ToolCallSettlement,
  toolCallSettlementOf,
} from "@repo/features/turn-run";
import {
  ACTION_RESULT_STATUS,
  isRecord,
  isWireString,
  type UnparsedWireValue,
  valueFromJsonText,
  type WireRecord,
  type WireValue,
} from "@repo/wire";
import {
  GoalNoticeSchema,
  type UsageLimitAgent,
  type UsageLimitAnswer,
} from "@repo/wire/ui-messages";
import { wellFormedText } from "@repo/wire/well-formed";
import { Option, Schema } from "effect";
import { NATIVE_ENDING, NATIVE_MOMENT, type NativeMoment } from "./native-moments.js";

export const FAILURE_CHARS = 300;

const END_DETAIL_CHARS = 1000;

/**
 * OpenAI's code for a refusal of a ChatGPT plan, such as
 * `subscription_sharing_user_not_eligible`, whole, with its reason after
 * the prefix as its one group: what a failed Codex turn reads its plan's
 * status from (`codex-moments.ts`), wherever it stands in OpenAI's words,
 * and what a launch's words keep word for word where it stands alone
 * (`redactKeepingPlanCodes`).
 */
export const PLAN_REFUSAL_CODE = /\b(?:subscription_sharing|chatpass_v2)_([a-z_]+)\b/g;

/**
 * Whether a plan code found at `index` stands alone, so its words may be
 * kept beside redacted text: only between whitespace or quotes, or with a
 * `,` or `;` after it, as a JSON error and a turn's failure words set it.
 * Note that a code touching any other character, a `.` or a `)` among them,
 * is redacted with what it touches (#6988), since that character could join
 * it to a credential's value, whose rest would then be too short to read as
 * one.
 */
function standsAlone(text: string, index: number, length: number): boolean {
  const before = text[index - 1];
  const after = text[index + length];

  return (
    (before === undefined || /[\s"']/.test(before)) &&
    (after === undefined || /[\s"',;]/.test(after))
  );
}

const NUL_KEPT_AS = "\uFFFD";

function storableText(text: string): string {
  return wellFormedText(text).replaceAll("\u0000", NUL_KEPT_AS);
}

export function storableValue(value: WireValue): WireValue {
  if (isWireString(value)) return storableText(value);

  if (Array.isArray(value)) return value.map(storableValue);

  if (!isRecord(value)) return value;

  return Object.fromEntries(
    Object.entries(value).map(([key, each]) => [storableText(key), storableValue(each)]),
  );
}

export function watchedOfMeta(meta: WireValue | null | undefined): WireRecord | undefined {
  const value =
    meta === undefined || meta === null || !isRecord(meta)
      ? undefined
      : meta[WORKSPACE_MCP_WATCHED_META];

  return value !== undefined && isRecord(value) ? value : undefined;
}

export const PICTURE_STAND_IN = "[image]";

const readTextBlock = Schema.decodeUnknownOption(
  Schema.Struct({ type: Schema.Literal("text"), text: Schema.String }),
);

const readKeptPictureBlock = Schema.decodeUnknownOption(
  Schema.Struct({ [RUNNER_KEPT_PICTURE_KEY]: keptPictureSchema }),
);

export interface BlocksAnswer {
  readonly text: string;
  readonly pictures: readonly KeptPicture[];
}

export function blocksAnswer(blocks: readonly WireValue[]): BlocksAnswer {
  const words: string[] = [];
  const pictures: KeptPicture[] = [];

  for (const block of blocks) {
    const text = readTextBlock(block);

    if (Option.isSome(text)) {
      words.push(text.value.text);
      continue;
    }

    words.push(PICTURE_STAND_IN);
    const kept = readKeptPictureBlock(block);

    if (Option.isSome(kept)) pictures.push(kept.value[RUNNER_KEPT_PICTURE_KEY]);
  }

  return { text: words.join("\n"), pictures };
}

export function workspaceAnswerText(content: readonly WireValue[]): string {
  for (const block of content) {
    const read = readTextBlock(block);

    if (Option.isSome(read)) return read.value.text;
  }

  return "";
}

const readType = Schema.decodeUnknownOption(Schema.Struct({ type: Schema.String }));

const readAccepted = Schema.decodeUnknownOption(
  Schema.Struct({ uuid: Schema.String, snapshot: Schema.optionalKey(Schema.Unknown) }),
);

const CommitSchema = Schema.String.check(Schema.isPattern(/^[0-9a-f]{40,64}$/u));

const readSnapshot = Schema.decodeUnknownOption(
  Schema.Struct({
    commit: CommitSchema,
    head: Schema.optionalKey(CommitSchema),
    branch: Schema.optionalKey(Schema.String),
  }),
);

const readFiles = Schema.decodeUnknownOption(Schema.Struct({ files: TurnFilesSummarySchema }));

function filesOf(message: WireValue): { readonly files?: TurnFilesSummaryView } {
  return Option.match(readFiles(message), {
    onSome: ({ files }) => ({ files }),
    onNone: () => ({}),
  });
}

const readConnectionLost = Schema.decodeUnknownOption(Schema.Struct({ host: Schema.String }));

const readConnectionRestored = Schema.decodeUnknownOption(
  Schema.Struct({ host: Schema.String, carryOn: Schema.Boolean }),
);

const readGoal = Schema.decodeUnknownOption(GoalNoticeSchema);

const readOutOfMemory = Schema.decodeUnknownOption(
  Schema.Struct({ callId: Schema.String, memoryGb: Schema.Int.check(Schema.isGreaterThan(0)) }),
);

const readEnd = Schema.decodeUnknownOption(
  Schema.Struct({
    reason: Schema.Literals(Object.values(RUNNER_END)),
    detail: Schema.optionalKey(Schema.String),
  }),
);

const ENDING_OF_RUNNER_END = {
  [RUNNER_END.TURN_ENDED]: NATIVE_ENDING.DONE,
  [RUNNER_END.STOPPED]: NATIVE_ENDING.STOPPED,
  [RUNNER_END.INPUT_CLOSED]: NATIVE_ENDING.FAILED,
  [RUNNER_END.FAILED]: NATIVE_ENDING.FAILED,
  [RUNNER_END.IDLED]: NATIVE_ENDING.DONE,
} as const satisfies Record<RunnerEnd, (typeof NATIVE_ENDING)[keyof typeof NATIVE_ENDING]>;

const QUIET_ENDS: ReadonlySet<RunnerEnd> = new Set([
  RUNNER_END.TURN_ENDED,
  RUNNER_END.STOPPED,
  RUNNER_END.IDLED,
]);

function endMoments(message: WireValue): readonly NativeMoment[] {
  const read = readEnd(message);

  if (Option.isNone(read)) return [];
  const { reason, detail } = read.value;
  const said = detail === undefined ? reason : `${reason} ${detail}`;

  return [
    {
      kind: NATIVE_MOMENT.ENDED,
      ending: ENDING_OF_RUNNER_END[reason],
      ...(QUIET_ENDS.has(reason)
        ? undefined
        : { detail: redactKeepingPlanCodes(said).slice(0, END_DETAIL_CHARS) }),
      ...(reason === RUNNER_END.FAILED ? { launchFailed: true } : undefined),
      ...filesOf(message),
    },
  ];
}

export function redactKeepingPlanCodes(text: string): string {
  let kept = "";
  let from = 0;

  for (const code of text.matchAll(PLAN_REFUSAL_CODE)) {
    if (!standsAlone(text, code.index, code[0].length)) continue;
    kept += redactCredentials(text.slice(from, code.index)) + code[0];
    from = code.index + code[0].length;
  }

  return kept + redactCredentials(text.slice(from));
}

export function runnerMoments(message: WireValue): Option.Option<readonly NativeMoment[]> {
  const type = Option.map(readType(message), (read) => read.type);

  if (Option.isNone(type)) return Option.none();

  switch (type.value) {
    case RUNNER_EVENT.ACCEPTED:
      return Option.some(
        Option.match(readAccepted(message), {
          onSome: ({ uuid, snapshot }): readonly NativeMoment[] => [
            {
              kind: NATIVE_MOMENT.LINE_ACCEPTED,
              clientId: uuid,
              ...Option.match(readSnapshot(snapshot), {
                onSome: (read) => ({ snapshot: read }),
                onNone: () => undefined,
              }),
            },
          ],
          onNone: () => [],
        }),
      );
    case RUNNER_EVENT.WAITING:
      return Option.some([{ kind: NATIVE_MOMENT.WAITING }]);
    case RUNNER_EVENT.CONNECTION_LOST:
      return Option.some(
        Option.match(readConnectionLost(message), {
          onSome: ({ host }): readonly NativeMoment[] => [
            { kind: NATIVE_MOMENT.CONNECTION_LOST, host },
          ],
          onNone: () => [],
        }),
      );
    case RUNNER_EVENT.CONNECTION_RESTORED:
      return Option.some(
        Option.match(readConnectionRestored(message), {
          onSome: ({ host, carryOn }): readonly NativeMoment[] => [
            { kind: NATIVE_MOMENT.CONNECTION_RESTORED, host, carryOn },
          ],
          onNone: () => [],
        }),
      );
    case RUNNER_EVENT.IDLE:
      return Option.some([
        { kind: NATIVE_MOMENT.ENDED, ending: NATIVE_ENDING.DONE, warm: true, ...filesOf(message) },
      ]);
    case RUNNER_EVENT.END:
      return Option.some(endMoments(message));
    case RUNNER_EVENT.GOAL:
      return Option.some(
        Option.match(readGoal(message), {
          onSome: (notice): readonly NativeMoment[] => [{ kind: NATIVE_MOMENT.GOAL, notice }],
          onNone: () => [],
        }),
      );
    case RUNNER_EVENT.OUT_OF_MEMORY:
      return Option.some(
        Option.match(readOutOfMemory(message), {
          onSome: ({ callId, memoryGb }): readonly NativeMoment[] => [
            { kind: NATIVE_MOMENT.OUT_OF_MEMORY, callId, memoryGb },
          ],
          onNone: () => [],
        }),
      );
    case RUNNER_EVENT.APPROVAL_REQUESTED:
    case RUNNER_EVENT.APPROVAL_RESOLVED:
      return Option.some([]);
    default:
      return Option.none();
  }
}

const MACHINE_TOOLS: ReadonlySet<string> = new Set([AGENT_TOOL.RUN_ON_MAC, AGENT_TOOL.COMPUTER]);

const MACHINE_NOT_RUN = "not-run";

type ToolAnswer =
  | {
      readonly workspaceTool: true;
      readonly name: string;
      readonly text: string;
      readonly watched?: WireRecord | undefined;
    }
  | {
      readonly workspaceTool: false;
      readonly text: string;
      readonly output: UnparsedWireValue;
      readonly pictures?: readonly KeptPicture[];
    };

function answerSettlement(answer: ToolAnswer, isError: boolean): ToolCallSettlement {
  const read: UnparsedWireValue = answer.workspaceTool
    ? storableValue(valueFromJsonText(answer.text))
    : answer.output;

  const watched = answer.workspaceTool ? answer.watched : undefined;

  const output: UnparsedWireValue =
    isRecord(read) && watched !== undefined ? storableValue({ ...watched, ...read }) : read;

  const status = isRecord(output) && isWireString(output.status) ? output.status : undefined;

  const notRun =
    answer.workspaceTool && MACHINE_TOOLS.has(answer.name) && status === MACHINE_NOT_RUN;

  if (isError && !notRun) {
    return {
      state: TOOL_CALL_SETTLEMENT.OUTPUT_ERROR,
      output,
      errorText: answer.text,
      status: ACTION_RESULT_STATUS.REJECTED,
    };
  }

  if (!answer.workspaceTool) return toolCallSettlementOf(JSON.stringify(answer.output), undefined);

  return toolCallSettlementOf(JSON.stringify(output), status);
}

export function toolAnswerSettlement(answer: ToolAnswer, isError: boolean): ToolCallSettlement {
  const settled = answerSettlement(answer, isError);
  const pictures = answer.workspaceTool ? undefined : answer.pictures;

  return pictures === undefined || pictures.length === 0 ? settled : { ...settled, pictures };
}

export function usageLimitSettlement(agent: UsageLimitAgent): ToolCallSettlement {
  const answer: UsageLimitAnswer = { usageLimit: { agent, resetsAt: null } };

  return toolCallSettlementOf(JSON.stringify(answer), undefined);
}
