import { GITHUB_APPROVAL_WORDS } from "@repo/features/github-held-elsewhere";
import { hasConnectedProvider } from "@repo/features/provider-key-wire";
import { NEW_WORKSPACE_WORDS } from "@repo/features/workspace-settings-words";
import { heldValue } from "@repo/host/held-read";
import { SETUP_WORDS } from "@repo/settings";
import { AuthPage, AuthStepFoot, ProductMark } from "@repo/ui";
import { isComposingKey } from "@repo/ui/composing-key";
import { useCallback, useEffect, useRef, useState } from "react";
import { PreferencesWorkspaceProvider, useProviderKeys } from "../account-choices.js";
import { AgentConnectSection } from "../settings/agent-auth-section.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { GitHubSetup, useGitHubApprovalPending, useGitHubReached } from "./setup-github.js";
import { TeamForm, useTeamForm } from "./setup-team.js";

const STEP = {
  TEAM: 0,
  AGENTS: 1,
  GITHUB: 2,
} as const;

type Step = (typeof STEP)[keyof typeof STEP];

const TOTAL = Object.keys(STEP).length;

interface NewWorkspaceStepsProps {
  tasks: TasksControl;
  onClose: () => void;
}

export function NewWorkspaceSteps(props: NewWorkspaceStepsProps): React.JSX.Element {
  return <NewWorkspaceStep {...props} />;
}

function NewWorkspaceStep({ tasks, onClose }: NewWorkspaceStepsProps): React.JSX.Element {
  const [at, setAt] = useState<Step>(STEP.TEAM);
  const [made, setMade] = useState<string | undefined>(undefined);
  const github = useGitHubReached();
  const keys = heldValue(useProviderKeys(at === STEP.AGENTS ? made : undefined).held);
  const approvalPending = useGitHubApprovalPending(made);

  const nameField = useRef<HTMLInputElement | null>(null);
  useEffect(() => nameField.current?.focus(), []);
  const { onChooseWorkspace, onGoHome } = tasks;

  const teamForm = useTeamForm({
    made:
      made === undefined
        ? undefined
        : { id: made, name: tasks.newTask.workspaces.find((one) => one.id === made)?.name },
    onCreated: (workspaceId) => {
      setMade(workspaceId);
      onChooseWorkspace(workspaceId);
    },
    onDone: (failed) => {
      if (failed.length === 0) setAt(STEP.AGENTS);
    },
  });

  const { busy } = teamForm;
  const { saving } = github;

  const leave = useCallback(() => {
    if (busy || saving) return;
    onClose();

    if (made !== undefined) onGoHome();
  }, [busy, saving, made, onClose, onGoHome]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isComposingKey(event) || event.defaultPrevented) return;
      event.preventDefault();
      leave();
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [leave]);
  const exit = { label: made === undefined ? "Cancel" : "Close", onPress: leave };

  if (at === STEP.AGENTS && made !== undefined) {
    const next = () => setAt(STEP.GITHUB);
    const connected = keys !== undefined && hasConnectedProvider(keys);

    return (
      <AuthPage
        mark={<ProductMark />}
        exit={exit}
        title={SETUP_WORDS.AGENT}
        foot={
          <AuthStepFoot
            at={STEP.AGENTS + 1}
            total={TOTAL}
            onBack={() => setAt(STEP.TEAM)}
            onSkip={connected ? undefined : next}
            next={connected ? { label: "Continue", onPress: next } : undefined}
          />
        }
      >
        <PreferencesWorkspaceProvider value={made}>
          <AgentConnectSection />
        </PreferencesWorkspaceProvider>
      </AuthPage>
    );
  }

  if (at === STEP.GITHUB && made !== undefined) {
    return (
      <AuthPage
        mark={<ProductMark />}
        exit={exit}
        title="Connect GitHub"
        foot={
          <AuthStepFoot
            at={STEP.GITHUB + 1}
            total={TOTAL}
            onBack={github.saving ? undefined : () => setAt(STEP.AGENTS)}
            onSkip={github.ready || approvalPending ? undefined : leave}
            next={
              github.ready
                ? {
                    label: "Open workspace",
                    onPress: () => github.saveThen(leave),
                    busy: github.saving,
                    busyLabel: "Saving",
                  }
                : approvalPending
                  ? { label: GITHUB_APPROVAL_WORDS.SKIP, onPress: leave }
                  : undefined
            }
          />
        }
      >
        <GitHubSetup key={made} workspaceId={made} onReached={github.onReached} />
      </AuthPage>
    );
  }

  return (
    <AuthPage
      mark={<ProductMark />}
      exit={exit}
      title={NEW_WORKSPACE_WORDS.TITLE}
      foot={
        <AuthStepFoot
          at={STEP.TEAM + 1}
          total={TOTAL}
          next={{
            label: teamForm.label,
            onPress: teamForm.create,
            disabled: !teamForm.ready,
            busy,
            busyLabel: teamForm.busyLabel,
          }}
        />
      }
    >
      <TeamForm form={teamForm} nameRef={nameField} disabled={busy} />
    </AuthPage>
  );
}
