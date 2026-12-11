import { remedyLabel } from "@repo/features/failure-remedy";
import { agentShellPlace } from "@repo/features/run-actions-model";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { STATUS_TONE } from "@repo/ui";
import { useEffect, useState } from "react";
import { useAppCommand } from "../app-commands.js";
import { useToast } from "../toast.js";
import { useRepositoryRemedy } from "./repository-remedy.js";
import {
  TERMINAL_ASK,
  TERMINAL_TARGET,
  type TerminalAsk,
  terminalTarget,
} from "./terminal-entry.js";
import { TerminalPicker } from "./terminal-picker.js";
import { TERMINAL_KIND } from "./terminal-session.js";
import { type AgentsSource, agentsNow } from "./use-agents.js";
import type { SidePanelControl } from "./use-side-panel.js";
import { useOpenTerminalTab } from "./use-terminal-session.js";

export function useOpenTerminal(
  sidePanel: Pick<SidePanelControl, "onChoose" | "terminals" | "locals" | "viewedAt">,
  onShown: () => void,
): (agentId: string, ask: TerminalAsk) => void {
  const open = useOpenTerminalTab(TERMINAL_KIND.CLOUD, sidePanel, onShown);

  return (agentId, ask) => open(agentId, ask === TERMINAL_ASK.NEW);
}

export function TerminalCommands({
  here,
  agents,
  sidePanel,
  onShown,
}: {
  here: string | undefined;
  agents: AgentsSource;
  sidePanel: Pick<
    SidePanelControl,
    "onChoose" | "terminals" | "locals" | "viewedAt" | "lastTerminal"
  >;
  onShown: () => void;
}): React.JSX.Element {
  const agentIds =
    "rows" in agents
      ? agents.agentIds?.filter((agentId) => agentId !== agents.start.pending?.key)
      : agents.agents?.map((agent) => agent.id);

  const toast = useToast();
  const repositoryRemedy = useRepositoryRemedy();
  const [asking, setAsking] = useState<TerminalAsk | undefined>(undefined);
  const open = useOpenTerminal(sidePanel, onShown);

  const target = () => {
    const shellless = new Set(
      (agentsNow(agents).agents ?? [])
        .filter((agent) => agentShellPlace(agent) === undefined)
        .map((agent) => agent.id),
    );

    return terminalTarget({
      here,
      agents: (agentIds ?? []).filter((agentId) => !shellless.has(agentId)),
      lastUsed: sidePanel.lastTerminal,
    });
  };

  const run = (ask: TerminalAsk) => {
    const landed = target();

    if (landed.kind === TERMINAL_TARGET.AGENT) return open(landed.agentId, ask);
    setAsking(ask);
  };

  const waiting = asking !== undefined && agentIds !== undefined && agentIds.length > 0;
  useEffect(() => {
    if (!waiting) return;
    setAsking(undefined);
    const landed = target();

    if (landed.kind === TERMINAL_TARGET.AGENT) open(landed.agentId, asking);
  });
  useAppCommand(APP_COMMAND.SHOW_TERMINAL, () => run(TERMINAL_ASK.SHOW));
  useAppCommand(APP_COMMAND.NEW_TERMINAL, () => run(TERMINAL_ASK.NEW));

  const startAgent = () => {
    void agents.start.onPress().then((failure) => {
      if (failure === undefined) return;
      const label = remedyLabel(failure);
      const remedy = repositoryRemedy(failure, startAgent);

      const shown = {
        surface: FAILURE_SURFACE.AGENT_START,
        cause: failure.cause ?? { failure: failure.reason },
        about: { taskId: "taskId" in failure ? failure.taskId : undefined },
      };

      toast(
        label === undefined || remedy === undefined
          ? {
              words: failure.text,
              tone: STATUS_TONE.DANGER,
              failure: shown,
            }
          : {
              words: failure.text,
              tone: STATUS_TONE.DANGER,
              action: { label, onPress: remedy },
              failure: shown,
            },
      );
    });
  };

  return (
    <TerminalPicker
      open={asking !== undefined && !waiting}
      read={agentIds !== undefined}
      onStartAgent={startAgent}
      start={agents.start}
      onClose={() => setAsking(undefined)}
    />
  );
}
