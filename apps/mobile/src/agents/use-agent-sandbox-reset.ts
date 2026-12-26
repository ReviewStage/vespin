import { SANDBOX_RESET_FAILED } from "@repo/features/agent-refusal-words";
import { offersSandboxReset, SANDBOX_RESET_WORDS } from "@repo/features/task-agents-model";
import { ACT_KIND } from "@repo/host/acts";
import type { FollowedAgent } from "@repo/host/app-state-reads";
import { askToChoose, type BarMenuAction, BUZZ, GLYPH } from "@repo/ui-native";
import { useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useWrite } from "../use-write.js";

export function useAgentSandboxReset(
  agentId: string,
  agent: FollowedAgent | undefined,
): BarMenuAction | undefined {
  const acts = useHostActs();
  const write = useWrite();
  const [resetting, setResetting] = useState(false);

  if (agent === undefined || !offersSandboxReset(agent)) return undefined;

  const reset = () => {
    setResetting(true);
    void write(() => acts[ACT_KIND.AGENTS_RESET_SANDBOX]({ agentId }), {
      refused: (answer) => ("failure" in answer ? SANDBOX_RESET_FAILED : undefined),
      unanswered: SANDBOX_RESET_FAILED,
      went: BUZZ.SUCCESS,
    }).finally(() => setResetting(false));
  };

  return {
    label: resetting ? SANDBOX_RESET_WORDS.RUNNING : SANDBOX_RESET_WORDS.VERB,
    symbol: GLYPH.RESTORE,
    disabled: resetting,
    destructive: true,
    onPress: () =>
      askToChoose({
        title: SANDBOX_RESET_WORDS.TITLE,
        message: SANDBOX_RESET_WORDS.BODY,
        acts: [{ label: SANDBOX_RESET_WORDS.VERB, onPress: reset, destructive: true }],
      }),
  };
}
