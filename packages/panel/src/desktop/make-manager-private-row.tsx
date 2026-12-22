import { teammateStarter } from "@repo/features/agent-starter";
import type { AgentSummary } from "@repo/features/agent-wire";
import {
  MANAGER_MEMBER_FAILURE,
  MANAGER_VISIBILITY_WORDS,
  managerMadePrivateLines,
  managerNotMadePrivateNote,
} from "@repo/features/manager-members-view";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  BUTTON_VARIANT,
  Button,
  CONFIRM_LOSS,
  ConfirmConsequences,
  ConfirmDialog,
  SettingsRow,
  SettingsRowValue,
  useConfirmDialog,
} from "@repo/ui";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { ANSWER_ACCEPTED, refusedWith, sameAnswer, useConfirmAct } from "../confirm-act.js";
import { confirmFailure } from "../failure-report.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";

const WORDS = MANAGER_VISIBILITY_WORDS;

export function MakeManagerPrivateRow({
  agent,
  title,
  workspaceId,
  me,
  onMade,
}: {
  agent: Pick<AgentSummary, "id" | "startedBy">;
  title: string;
  workspaceId: string;
  me: string | undefined;
  onMade: () => void;
}): React.JSX.Element | null {
  const workspaces = useAppStateSlice(selectWorkspaces);
  const role = workspaces?.find((each) => each.id === workspaceId)?.role;
  const { mutateAsync: makePrivate } = useMutation(actMutation(ACT_KIND.AGENTS_MAKE_PRIVATE));

  const making = useMutation({
    mutationFn: async (): Promise<ActionResult> => {
      const answer = await makePrivate({ agentId: agent.id }).catch(
        unreachedAs(MANAGER_MEMBER_FAILURE.UNANSWERED),
      );

      return "failure" in answer
        ? {
            status: ACTION_RESULT_STATUS.REJECTED,
            reason: managerNotMadePrivateNote(answer.failure),
          }
        : ANSWER_ACCEPTED;
    },
    onSuccess: (answer) => {
      if (answer.status === ACTION_RESULT_STATUS.ACCEPTED) onMade();
    },
  });

  const act = useConfirmAct(making, {
    send: () => making.mutateAsync(),
    answered: sameAnswer,
    failed: refusedWith,
  });

  const confirm = useConfirmDialog(
    { subject: true, surfaceOpen: true },
    act,
    confirmFailure(FAILURE_SURFACE.MANAGER_SETTINGS),
  );

  const made = making.data?.status === ACTION_RESULT_STATUS.ACCEPTED;

  if (made || role === undefined || role === WORKSPACE_ROLE.MEMBER) return null;

  return (
    <>
      <SettingsRow label={WORDS.LABEL}>
        {() => (
          <>
            <SettingsRowValue>{WORDS.PUBLIC}</SettingsRowValue>
            <Button variant={BUTTON_VARIANT.OUTLINE} onClick={confirm.ask}>
              {WORDS.MAKE}
            </Button>
          </>
        )}
      </SettingsRow>
      <ConfirmDialog
        open
        confirm={confirm}
        question={{
          title: `Make ${title} private?`,
          verb: WORDS.MAKE,
          running: WORDS.MAKING,
          loss: CONFIRM_LOSS.IRREVERSIBLE,
          titleReplayMasked: true,
        }}
      >
        <ConfirmConsequences
          lines={managerMadePrivateLines(teammateStarter(agent.startedBy, me))}
        />
      </ConfirmDialog>
    </>
  );
}
