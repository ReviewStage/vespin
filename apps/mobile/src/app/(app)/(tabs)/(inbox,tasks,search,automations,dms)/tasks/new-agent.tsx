import { type AgentFork, continueFork } from "@repo/features/agent-fork-model";
import { REPLY_BUTTON_ACTION } from "@repo/features/reply-button-wire";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useShownAgent } from "../../../../../agents/use-agent.js";
import {
  type OpenedSuggestion,
  useOpenedSuggestion,
} from "../../../../../agents/use-suggestions.js";
import { NewAgentScreen } from "../../../../../screens/start-screens.js";

export { ScreenBoundary as ErrorBoundary } from "../../../../../screen-boundary.js";

export default function StartAgentRoute() {
  const {
    task = "",
    suggestedBy,
    button,
    forkOf,
    at,
    opening = "",
    continueOf,
  } = useLocalSearchParams<{
    task: string;
    suggestedBy?: string;
    button?: string;
    forkOf?: string;
    at?: string;
    opening?: string;
    continueOf?: string;
  }>();

  const read = useOpenedSuggestion({ suggestedBy, button });
  const opened = read?.view.action.kind === REPLY_BUTTON_ACTION.START ? read : undefined;
  const suggester = useShownAgent(suggestedBy ?? "");
  const [held, setHeld] = useState<OpenedSuggestion | undefined>(undefined);
  const source = useShownAgent(forkOf ?? continueOf ?? "");

  const fork: AgentFork | undefined =
    forkOf !== undefined && at !== undefined
      ? { agentId: forkOf, messageId: at, opening }
      : continueOf === undefined
        ? undefined
        : continueFork(continueOf);

  if (held === undefined && opened !== undefined) setHeld(opened);

  const shown = held ?? opened;

  return (
    <NewAgentScreen
      key={
        fork !== undefined
          ? source === undefined
            ? "fork"
            : "fork-read"
          : shown === undefined
            ? "draft"
            : "suggested"
      }
      taskId={suggester?.taskId ?? task}
      opened={fork === undefined ? shown : undefined}
      fork={fork}
    />
  );
}
