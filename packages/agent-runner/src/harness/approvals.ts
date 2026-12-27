import type {
  CanUseTool,
  PermissionResult,
  PermissionUpdate,
} from "@anthropic-ai/claude-agent-sdk";
import {
  type CommandPrefix,
  CommandPrefixSchema,
  cutText,
  type WireBoundaryInput,
} from "@repo/wire";
import { Array as Arr, Deferred, Effect, Option, Predicate, Ref, Schema, Stream } from "effect";
import type { EventSink } from "../events.js";
import {
  APPROVAL_BY,
  APPROVAL_DECISION,
  APPROVAL_INPUT,
  type ApprovalBy,
  type ApprovalDecision,
  CLAUDE_CODE_TOOL,
  type ContentBlock,
  type INPUT_LINE,
  type InputLine,
  RUNNER_EVENT,
  type RunnerApprovalRequested,
} from "../protocol.js";

const readPrefix = Schema.decodeUnknownOption(CommandPrefixSchema);

const DENIED = "The member denied this.";

type Settle = (
  decision: ApprovalDecision,
  by: ApprovalBy,
  message: string | undefined,
) => Effect.Effect<void>;

type Waiting = ReadonlyMap<string, Settle>;

interface Asked extends Omit<RunnerApprovalRequested, "type" | "input"> {
  readonly input: Readonly<ToolInput>;
}

export interface Approvals {
  readonly sink: Pick<EventSink, "emit">;
  readonly waiting: Ref.Ref<Waiting>;
}

type AskOptions = Parameters<CanUseTool>[2];

type ToolInput = Parameters<CanUseTool>[1];

export function cutInput(input: Readonly<ToolInput>): Record<string, WireBoundaryInput> {
  return Object.fromEntries(Object.entries(input).map(([key, value]) => [key, cut(value)]));
}

function cut<Value>(value: Value): WireBoundaryInput {
  if (Predicate.isString(value)) {
    return cutText(value, APPROVAL_INPUT.TEXT_MAX);
  }

  if (Arr.isArray(value)) return value.slice(0, APPROVAL_INPUT.ITEMS_MAX).map(cut);

  // SAFETY: a call's input is the JSON its tool was called with, so what is left is a JSON scalar.
  return Predicate.isObject(value) ? cutInput(value) : (value as WireBoundaryInput);
}

const PREFIX_WILDCARDS = [" *", ":*"] as const;

function suggestedPrefix(
  toolName: string,
  suggestions: readonly PermissionUpdate[],
): CommandPrefix | undefined {
  if (toolName !== CLAUDE_CODE_TOOL.BASH) return undefined;

  const rules = suggestions.flatMap((update) =>
    update.type === "addRules" && update.behavior === "allow" ? update.rules : [],
  );

  const [rule, ...others] = rules;

  if (rule === undefined || others.length > 0 || rule.toolName !== CLAUDE_CODE_TOOL.BASH)
    return undefined;
  const content = rule.ruleContent ?? "";
  const wildcard = PREFIX_WILDCARDS.find((each) => content.endsWith(each));

  if (wildcard === undefined) return undefined;
  const words = content.slice(0, -wildcard.length).trim().split(/ +/u);

  return Option.getOrUndefined(readPrefix(words));
}

function askedOf(toolName: string, input: ToolInput, options: AskOptions): Asked {
  const prefix = suggestedPrefix(toolName, options.suggestions ?? []);

  return {
    requestId: options.requestId,
    toolUseId: options.toolUseID,
    ...(options.agentID === undefined ? undefined : { agentId: options.agentID }),
    toolName,
    title: options.title ?? toolName,
    ...(options.description === undefined ? undefined : { description: options.description }),
    input,
    ...(prefix === undefined ? undefined : { commandPrefix: prefix }),
  };
}

function answerOf(
  input: ToolInput,
  suggestions: readonly PermissionUpdate[],
  decision: ApprovalDecision,
  message: string | undefined,
): PermissionResult {
  switch (decision) {
    case APPROVAL_DECISION.ALLOW:
      return { behavior: "allow", updatedInput: input };
    case APPROVAL_DECISION.ALLOW_FOR_AGENT:
      return {
        behavior: "allow",
        updatedInput: input,
        updatedPermissions: suggestions.map((rule) => ({ ...rule, destination: "session" })),
      };
    case APPROVAL_DECISION.DENY:
      return { behavior: "deny", message: message ?? DENIED };
  }
}

function abortOf(signal: AbortSignal): Effect.Effect<void> {
  return Effect.callback<void>((resume) => {
    if (signal.aborted) return resume(Effect.void);
    const aborted = () => resume(Effect.void);
    signal.addEventListener("abort", aborted, { once: true });

    return Effect.sync(() => signal.removeEventListener("abort", aborted));
  });
}

export const openApprovals = Effect.fn("agent-runner/openApprovals")(function* (
  sink: Pick<EventSink, "emit">,
) {
  const waiting = yield* Ref.make<Waiting>(new Map());

  return { sink, waiting } satisfies Approvals;
});

export const settleAsk = Effect.fn("agent-runner/settleAsk")(function* (
  approvals: Approvals,
  requestId: string,
  decision: ApprovalDecision,
  by: ApprovalBy,
  message?: string,
) {
  return yield* Effect.uninterruptible(
    Effect.gen(function* () {
      const settle = yield* Ref.modify(
        approvals.waiting,
        (waiting): readonly [Settle | undefined, Waiting] => {
          const found = waiting.get(requestId);

          if (found === undefined) return [undefined, waiting];
          const left = new Map(waiting);
          left.delete(requestId);

          return [found, left];
        },
      );

      if (settle === undefined) return false;
      const resolved = { type: RUNNER_EVENT.APPROVAL_RESOLVED, requestId, decision, by } as const;
      yield* approvals.sink.emit(resolved);
      yield* settle(decision, by, message);

      return true;
    }),
  );
});

export const takeApproval = Effect.fn("agent-runner/takeApproval")(function* (
  approvals: Approvals,
  { requestId, decision, message }: Extract<InputLine, { type: typeof INPUT_LINE.APPROVAL }>,
) {
  if (!(yield* settleAsk(approvals, requestId, decision, APPROVAL_BY.MEMBER, message))) {
    yield* Effect.logWarning("agent-runner: skipped an approval for no waiting call");
  }
});

export const denyWaiting = Effect.fn("agent-runner/denyWaiting")(function* (
  approvals: Approvals,
  by: ApprovalBy,
  message?: string,
) {
  for (const requestId of (yield* Ref.get(approvals.waiting)).keys()) {
    yield* settleAsk(approvals, requestId, APPROVAL_DECISION.DENY, by, message);
  }
});

export const denyForMessage = Effect.fn("agent-runner/denyForMessage")(function* (
  approvals: Approvals,
  content: readonly ContentBlock[],
) {
  const words = content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("\n\n")
    .trim();

  yield* denyWaiting(approvals, APPROVAL_BY.MESSAGE, words === "" ? undefined : words);
});

export function holdAsk<A>(
  approvals: Approvals,
  asked: Asked,
  answer: (decision: ApprovalDecision, by: ApprovalBy, message: string | undefined) => A,
  withdrawn?: Effect.Effect<void>,
): Effect.Effect<A> {
  return Effect.gen(function* () {
    const { requestId } = asked;
    const answered = yield* Deferred.make<A>();

    const settle: Settle = (decision, by, message) =>
      Deferred.succeed(answered, answer(decision, by, message)).pipe(Effect.asVoid);

    yield* Ref.update(approvals.waiting, (waiting) => new Map(waiting).set(requestId, settle));
    yield* approvals.sink.emit({
      ...asked,
      type: RUNNER_EVENT.APPROVAL_REQUESTED,
      input: cutInput(asked.input),
    });

    if (withdrawn !== undefined) {
      const gone = yield* Effect.raceFirst(
        Effect.as(Deferred.await(answered), false),
        Effect.as(withdrawn, true),
      );

      if (gone) yield* settleAsk(approvals, requestId, APPROVAL_DECISION.DENY, APPROVAL_BY.ABORTED);
    }

    return yield* Deferred.await(answered);
  });
}

const ask = Effect.fn("agent-runner/ask")(function* (
  approvals: Approvals,
  toolName: string,
  input: ToolInput,
  options: AskOptions,
) {
  const suggestions = options.suggestions ?? [];

  return yield* holdAsk(
    approvals,
    askedOf(toolName, input, options),
    (decision, _by, message) => answerOf(input, suggestions, decision, message),
    abortOf(options.signal),
  );
});

export function canUseToolOf(approvals: Approvals): CanUseTool {
  return async (toolName, input, options) => {
    const answers = Stream.toAsyncIterable(
      Stream.fromEffect(ask(approvals, toolName, input, options)),
    );

    for await (const answer of answers) return answer;

    return { behavior: "deny", message: DENIED };
  };
}
