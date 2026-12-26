import type { AgentToolPin } from "@repo/agent-runner/pins";
import { type LocalAgentClis, LocalAgentClisUnavailable } from "@repo/host/seams";
import { Effect, Option } from "effect";
import { keptToolBinary, localAgentTool } from "./local-agent-tools.js";

const SETUP_FAILURE = {
  CLAUDE_CODE: "Claude Code couldn't be downloaded or didn't pass its check",
  CODEX: "Codex couldn't be downloaded or didn't pass its check",
  GH: "GitHub's CLI couldn't be downloaded or didn't pass its check",
  CURSOR: "Grok Build's SDK couldn't be downloaded or didn't pass its check",
} as const;

export interface AgentCliPins {
  readonly claude: AgentToolPin;
  readonly codex: AgentToolPin;
  readonly gh: AgentToolPin;
  readonly cursor?: AgentToolPin | undefined;
}

export function localAgentClis(stateRoot: string, pins: AgentCliPins): LocalAgentClis {
  const wanted = [
    { pin: pins.claude, failure: SETUP_FAILURE.CLAUDE_CODE },
    { pin: pins.codex, failure: SETUP_FAILURE.CODEX },
    { pin: pins.gh, failure: SETUP_FAILURE.GH },
    ...(pins.cursor === undefined ? [] : [{ pin: pins.cursor, failure: SETUP_FAILURE.CURSOR }]),
  ];

  return {
    paths: {
      claude: keptToolBinary(stateRoot, pins.claude),
      codex: keptToolBinary(stateRoot, pins.codex),
      gh: keptToolBinary(stateRoot, pins.gh),
      ...(pins.cursor === undefined
        ? undefined
        : { cursor: keptToolBinary(stateRoot, pins.cursor) }),
    },
    ready: (preparing) =>
      Effect.gen(function* () {
        const once = yield* Effect.cached(preparing);

        const had = yield* Effect.forEach(
          wanted,
          ({ pin, failure }) =>
            Effect.map(localAgentTool(stateRoot, pin, once), (tool) =>
              Option.isNone(tool) ? failure : undefined,
            ),
          { concurrency: "unbounded" },
        );

        const failed = had.find((failure) => failure !== undefined);

        if (failed !== undefined) return yield* new LocalAgentClisUnavailable({ detail: failed });
      }),
  };
}
