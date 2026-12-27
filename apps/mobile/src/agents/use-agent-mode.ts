import type { AgentPermissionMode } from "@repo/features/agent-approval-wire";
import {
  type AgentModeSelection,
  agentModeSelection,
  composerModeSelection,
} from "@repo/features/agent-runtime-modes";
import { ACT_KIND } from "@repo/host/acts";
import type { FollowedAgent } from "@repo/host/app-state-reads";
import { PERMISSION_MODE_HINT, PERMISSION_MODE_LABEL, PERMISSION_MODE_WORDS } from "@repo/settings";
import { BUZZ, buzz, type Glyph, PERMISSION_MODE_GLYPH } from "@repo/ui-native";
import { useRef, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useAgentRow } from "../tasks/task-windows.js";
import { useWrite } from "../use-write.js";
import { useKeepAgentChoice } from "./use-agent.js";

interface ModeOption {
  readonly id: AgentPermissionMode;
  readonly label: string;
  readonly hint: string;
  readonly symbol: Glyph;
}

function modeOptions(modes: readonly AgentPermissionMode[]): readonly ModeOption[] {
  return modes.map((mode) => ({
    id: mode,
    label: PERMISSION_MODE_LABEL[mode],
    hint: PERMISSION_MODE_HINT[mode],
    symbol: PERMISSION_MODE_GLYPH[mode],
  }));
}

export interface AgentMode {
  readonly mode: AgentPermissionMode;
  readonly modes: readonly ModeOption[];
  readonly note: string | undefined;
  readonly refusals: number;
  readonly choose: (mode: string) => void;
}

function useModeChoice(
  agentId: string,
  selection: AgentModeSelection | undefined,
): AgentMode | undefined {
  const acts = useHostActs();
  const send = useWrite();
  const keepChoice = useKeepAgentChoice(agentId);
  const [note, setNote] = useState<string | undefined>(undefined);
  const writes = useRef(0);
  const [refusals, setRefusals] = useState(0);

  if (selection === undefined) return undefined;

  const { mode, modes } = selection;

  return {
    mode,
    modes: modeOptions(modes),
    note,
    refusals,
    choose: (id) => {
      const picked = modes.find((each) => each === id);

      if (picked === undefined || picked === mode) return;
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
      }).then((went) => {
        if (went) keepChoice();
        else if (write === writes.current) setRefusals((count) => count + 1);
      });
    },
  };
}

export function useComposerMode(
  agentId: string,
  shown: FollowedAgent | undefined,
): AgentMode | undefined {
  const followed = useAgentRow(agentId);

  return useModeChoice(agentId, composerModeSelection(followed ?? shown));
}

export function useManagerMode(
  agentId: string,
  agent: FollowedAgent | undefined,
): AgentMode | undefined {
  return useModeChoice(agentId, agentModeSelection(agent));
}
