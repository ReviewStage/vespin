import { InlineRefStillScope } from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { usePreferencesWorkspace } from "./account-choices.js";
import { LinkWorkspaceProvider } from "./copy-link-item.js";
import { type NamedMachine, OnMachine } from "./tasks/on-machine.js";
import { useWorkspaceStepOf } from "./tasks/workspace-step.js";

function AskMachine({ machine }: { machine: NamedMachine }): React.JSX.Element {
  const workspaceId = usePreferencesWorkspace();
  const stepOf = useWorkspaceStepOf();

  return (
    <LinkWorkspaceProvider value={workspaceId === undefined ? undefined : stepOf(workspaceId)}>
      <InlineRefStillScope>
        <ReplayPrivate>
          <OnMachine machine={machine} />
        </ReplayPrivate>
      </InlineRefStillScope>
    </LinkWorkspaceProvider>
  );
}

export function AskTitle({
  words,
  machine,
  icon,
}: {
  words: string;
  machine: NamedMachine | undefined;
  icon?: ReactNode;
}): React.JSX.Element {
  return (
    <span className="flex min-w-0 items-center gap-field-gap">
      {icon}
      <span className="flex min-w-0 flex-col items-start gap-tight-gap">
        <span>{words}</span>
        {machine === undefined ? null : (
          <span className="max-w-full font-text text-caption">
            <AskMachine machine={machine} />
          </span>
        )}
      </span>
    </span>
  );
}
