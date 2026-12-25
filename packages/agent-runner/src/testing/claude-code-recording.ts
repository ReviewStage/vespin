import { readFileSync } from "node:fs";
import {
  INPUT_LINE,
  type InputLine,
  RUNNER_END,
  RUNNER_EVENT,
  type RunnerMessage,
} from "../protocol.js";
import { NOTHING_IN_FLIGHT, type Step } from "./recorded-stream.js";

const RECORDING = new URL("./claude-code.jsonl", import.meta.url);

export const RECORDED_LAUNCH = { FRESH: "fresh", RESUMED: "resumed" } as const;

type RecordedLaunch = (typeof RECORDED_LAUNCH)[keyof typeof RECORDED_LAUNCH];

interface RecordedEvent {
  readonly launch: RecordedLaunch;
  readonly message: RunnerMessage;
}

export function recordedMessages(launch: RecordedLaunch): readonly RunnerMessage[] {
  return readFileSync(RECORDING, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line): RecordedEvent => JSON.parse(line))
    .flatMap((event) => (event.launch === launch ? [event.message] : []));
}

export function recordedSteps(messages: readonly RunnerMessage[]): readonly Step[] {
  return messages.flatMap((message): readonly Step[] => {
    if (!("type" in message)) return [];

    switch (message.type) {
      case RUNNER_EVENT.APPROVAL_REQUESTED: {
        const { toolName, title, description, requestId, toolUseId } = message;
        const input = JSON.parse(JSON.stringify(message.input));
        const described = description === undefined ? undefined : { description };

        return [
          {
            askPermission: {
              toolName,
              input,
              title,
              requestId,
              toolUseID: toolUseId,
              ...described,
            },
          },
        ];
      }

      case RUNNER_EVENT.ACCEPTED:
      case RUNNER_EVENT.APPROVAL_RESOLVED:
      case RUNNER_EVENT.IDLE:
      case RUNNER_EVENT.END:
        return [];
      case "result":
        return [{ stopHook: NOTHING_IN_FLIGHT }, { emit: JSON.parse(JSON.stringify(message)) }];
      default:
        return [{ emit: JSON.parse(JSON.stringify(message)) }];
    }
  });
}

export function recordedLine(message: RunnerMessage): InputLine | undefined {
  if (!("type" in message)) return undefined;

  if (message.type === RUNNER_EVENT.ACCEPTED) {
    const content = [{ type: "text", text: "A recorded message." }] as const;

    return { type: INPUT_LINE.MESSAGE, uuid: message.uuid, content };
  }

  if (message.type === RUNNER_EVENT.APPROVAL_RESOLVED) {
    const { requestId, decision } = message;

    return { type: INPUT_LINE.APPROVAL, requestId, decision };
  }

  return message.type === RUNNER_EVENT.END && message.reason === RUNNER_END.IDLED
    ? { type: INPUT_LINE.RETIRE }
    : undefined;
}
