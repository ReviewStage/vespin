import { type AgentFork, continueFork } from "@repo/features/agent-fork-model";
import { useLocalSearchParams } from "expo-router";
import { useShownAgent } from "../../../../../agents/use-agent.js";
import { NewAgentScreen } from "../../../../../screens/start-screens.js";

export { ScreenBoundary as ErrorBoundary } from "../../../../../screen-boundary.js";

export default function StartAgentRoute() {
  const {
    task = "",
    forkOf,
    at,
    opening = "",
    continueOf,
  } = useLocalSearchParams<{
    task: string;
    forkOf?: string;
    at?: string;
    opening?: string;
    continueOf?: string;
  }>();

  const source = useShownAgent(forkOf ?? continueOf ?? "");

  const fork: AgentFork | undefined =
    forkOf !== undefined && at !== undefined
      ? { agentId: forkOf, messageId: at, opening }
      : continueOf === undefined
        ? undefined
        : continueFork(continueOf);

  return (
    <NewAgentScreen
      key={fork !== undefined ? (source === undefined ? "fork" : "fork-read") : "draft"}
      taskId={task}
      fork={fork}
    />
  );
}
