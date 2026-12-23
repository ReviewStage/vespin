import { signedInAccountId } from "@repo/credentials/snapshot";
import { GITHUB_APPROVAL_WORDS } from "@repo/features/github-held-elsewhere";
import type { OtherWorkspaceProviders } from "@repo/features/provider-key-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { NEW_WORKSPACE_WORDS } from "@repo/features/workspace-settings-words";
import { ACT_KIND } from "@repo/host/acts";
import { AuthPage, AuthStepFoot, GAP, ProductMark, Stack } from "@repo/ui";
import { isComposingKey } from "@repo/ui/composing-key";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { providerKeysQuery } from "../live-reads.js";
import {
  CarryOverOption,
  COPY_CONNECTIONS_FAILED,
  connectedProvidersOf,
} from "../settings/carry-over-connections.js";
import { rejectedWith, useRefusalToast } from "../settings/instant-writes.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { GitHubSetup, useGitHubApprovalPending, useGitHubReached } from "./setup-github.js";
import { TeamForm, useTeamForm } from "./setup-team.js";

const STEP = {
  TEAM: 0,
  GITHUB: 1,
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
  const [carryOver, setCarryOver] = useState(true);
  const approvalPending = useGitHubApprovalPending(made);
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const currentWorkspaceId = tasks.newTask.workspaceId;
  const currentWorkspace = tasks.newTask.workspaces.find((one) => one.id === currentWorkspaceId);
  const keys = useQuery(providerKeysQuery(accountId, currentWorkspaceId));
  const { mutateAsync: copyProviderKeys } = useMutation(actMutation(ACT_KIND.PROVIDER_KEYS_COPY));
  const refusalToast = useRefusalToast(FAILURE_SURFACE.AGENT_KEY_SAVE);

  const currentProviders = connectedProvidersOf(keys.data);

  const carryOverSource: OtherWorkspaceProviders | undefined =
    currentWorkspace !== undefined && currentProviders.length > 0
      ? {
          workspaceId: currentWorkspace.id,
          workspaceName: currentWorkspace.name,
          providers: currentProviders,
        }
      : keys.data?.otherWorkspaces?.[0];

  const nameField = useRef<HTMLInputElement | null>(null);
  useEffect(() => nameField.current?.focus(), []);
  const { onChooseWorkspace, onGoHome } = tasks;

  const teamForm = useTeamForm({
    made:
      made === undefined
        ? undefined
        : { id: made, name: tasks.newTask.workspaces.find((one) => one.id === made)?.name },
    onCreated: async (workspaceId) => {
      setMade(workspaceId);

      if (carryOver && carryOverSource !== undefined) {
        try {
          const answer = await copyProviderKeys({
            sourceWorkspaceId: carryOverSource.workspaceId,
            workspaceId,
          });

          if ("failure" in answer) refusalToast(rejectedWith(COPY_CONNECTIONS_FAILED));
        } catch {
          refusalToast(rejectedWith(COPY_CONNECTIONS_FAILED));
        }
      }

      onChooseWorkspace(workspaceId);
    },
    onDone: (failed) => {
      if (failed.length === 0) setAt(STEP.GITHUB);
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

    window.addEventListener("keydown", onKey, true);

    return () => window.removeEventListener("keydown", onKey, true);
  }, [leave]);
  const exit = { label: made === undefined ? "Cancel" : "Close", onPress: leave };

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
            onBack={github.saving ? undefined : () => setAt(STEP.TEAM)}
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
      description={
        made === undefined ? "Tasks, agents, and repositories, shared with your team." : undefined
      }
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
      <Stack gap={GAP.SECTION}>
        <TeamForm form={teamForm} nameRef={nameField} disabled={busy} />
        {made === undefined && carryOverSource !== undefined ? (
          <CarryOverOption
            source={carryOverSource}
            checked={carryOver}
            disabled={busy}
            onChange={setCarryOver}
          />
        ) : null}
      </Stack>
    </AuthPage>
  );
}
