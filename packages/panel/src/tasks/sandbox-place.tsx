import {
  type AgentSandbox,
  SANDBOX_STATE,
  type SandboxState,
} from "@repo/features/agent-sandbox-wire";
import { Badge, STATUS_TONE, StatusGlyph, type StatusTone, useMinute } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { Clock, Duration, Effect } from "effect";
import { useEffect, useState } from "react";
import { rendererFork } from "../renderer-runtime.js";
import { sandboxStandingAt, sandboxStandingEdge } from "./sandbox-standing.js";

export const SANDBOX_STATE_WORDS = {
  [SANDBOX_STATE.OFF]: "Off",
  [SANDBOX_STATE.BOOTING]: "Booting",
  [SANDBOX_STATE.RUNNING]: "Running",
} as const satisfies Record<SandboxState, string>;

const STATE_TONE = {
  [SANDBOX_STATE.OFF]: STATUS_TONE.NEUTRAL,
  [SANDBOX_STATE.BOOTING]: STATUS_TONE.STARTING,
  [SANDBOX_STATE.RUNNING]: STATUS_TONE.COMPLETE,
} as const satisfies Record<SandboxState, StatusTone>;

export function useSandboxState(sandbox: AgentSandbox | undefined): SandboxState {
  const [passed, setPassed] = useState(0);
  const now = Math.max(useMinute(), passed);
  const edge = sandboxStandingEdge(sandbox, now);
  useEffect(() => {
    if (edge === undefined) return undefined;

    const until: Effect.Effect<void> = Effect.flatMap(Clock.currentTimeMillis, (at) =>
      at >= edge
        ? Effect.sync(() => setPassed(edge))
        : Effect.andThen(
            Effect.sleep(Duration.millis(edge - at)),
            Effect.suspend(() => until),
          ),
    );

    return rendererFork(until);
  }, [edge]);

  return sandboxStandingAt(sandbox, now);
}

export function SandboxStateGlyph({ state }: { state: SandboxState }): React.JSX.Element {
  return (
    <StatusGlyph tone={STATE_TONE[state]} label={SANDBOX_STATE_WORDS[state]} hinted={false}>
      <GLYPH.CLOUD aria-hidden="true" />
    </StatusGlyph>
  );
}

export function SandboxStateWords({ state }: { state: SandboxState }): React.JSX.Element {
  return (
    <Badge tone={STATE_TONE[state]} live={state !== SANDBOX_STATE.OFF}>
      {SANDBOX_STATE_WORDS[state]}
    </Badge>
  );
}
