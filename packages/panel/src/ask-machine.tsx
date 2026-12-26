import { InlineRefStillScope } from "@repo/ui";
import { usePreferencesWorkspace } from "./account-choices.js";
import { LinkWorkspaceProvider } from "./copy-link-item.js";
import { type NamedMachine, OnMachine } from "./tasks/on-machine.js";
import { useWorkspaceStepOf } from "./tasks/workspace-step.js";

export function AskMachine({ machine }: { machine: NamedMachine }): React.JSX.Element {
  const workspaceId = usePreferencesWorkspace();
  const stepOf = useWorkspaceStepOf();

  return (
    <LinkWorkspaceProvider value={workspaceId === undefined ? undefined : stepOf(workspaceId)}>
      <InlineRefStillScope>
        <OnMachine machine={machine} />
      </InlineRefStillScope>
    </LinkWorkspaceProvider>
  );
}
