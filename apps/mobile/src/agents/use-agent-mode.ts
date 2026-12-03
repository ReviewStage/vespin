import {
  AGENT_PERMISSION_MODE,
  type AgentPermissionMode,
} from "@repo/features/agent-approval-wire";
import { modesOf } from "@repo/features/agent-runtime-modes";
import { ACT_KIND } from "@repo/host/acts";
import type { FollowedAgent } from "@repo/host/app-state-reads";
import { PERMISSION_MODE_HINT, PERMISSION_MODE_LABEL, PERMISSION_MODE_WORDS } from "@repo/settings";
import { BUZZ, buzz } from "@repo/ui-native";
import { useRef, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useWrite } from "../use-write.js";
import { useFollowedAgent } from "./use-agent.js";

interface ModeOption {
  readonly id: AgentPermissionMode;
  readonly label: string;
  readonly hint: string;
}

function modeOptions(modes: readonly AgentPermissionMode[]): readonly ModeOption[] {
  return modes.map((mode) => ({
    id: mode,
    label: PERMISSION_MODE_LABEL[mode],
    hint: PERMISSION_MODE_HINT[mode],
  }));
}

export interface AgentMode {
  readonly mode: AgentPermissionMode;
  readonly modes: readonly ModeOption[];
  readonly note: string | undefined;
  readonly choose: (mode: AgentPermissionMode) => void;
}

export function useAgentMode(
  agentId: string,
  shown?: FollowedAgent | undefined,
): AgentMode | undefined {
  const acts = useHostActs();
  const send = useWrite();
  const followed = useFollowedAgent(agentId);
  const agent = followed ?? shown;
  const [note, setNote] = useState<string | undefined>(undefined);
  const writes = useRef(0);

  const modes = modesOf(agent?.runtime);

  if (agent === undefined || modes.length < 2) return undefined;

  const mode = agent.permissionMode ?? AGENT_PERMISSION_MODE.FULL_ACCESS;

  return {
    mode,
    modes: modeOptions(modes),
    note,
    choose: (picked) => {
      if (picked === mode) return;
      writes.current += 1;
      const write = writes.current;
      setNote(undefined);
      buzz(BUZZ.SELECTION);
      send(() => acts[ACT_KIND.AGENTS_PERMISSION_MODE]({ agentId, permissionMode: picked }), {
        refused: (answer) =>
          "failure" in answer ? PERMISSION_MODE_WORDS.CHANGE_FAILED : undefined,
        unanswered: PERMISSION_MODE_WORDS.CHANGE_FAILED,
        inPlace: (words) => {
          if (write === writes.current) setNote(words);
        },
      });
    },
  };
}
