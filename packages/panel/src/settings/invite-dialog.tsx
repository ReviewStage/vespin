import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  INVITATION_ROLE,
  type WorkspaceInvitation,
  type WorkspaceInviteRefused,
} from "@repo/features/workspace-invitation-wire";
import {
  INVITATION_ROLE_DETAIL,
  INVITATION_ROLES,
  INVITATION_WORDS,
  INVITE_ADMIN_OWNER_ONLY,
  workspaceInviteBatchRefusalWords,
} from "@repo/features/workspace-settings-words";
import { ACT_KIND } from "@repo/host/acts";
import {
  CHOICE_LOOK,
  ChoiceList,
  type ChoiceOption,
  DIALOG_TONE,
  Dialog,
  DialogActions,
  EmailChipsField,
  FormField,
  Stack,
  useConfirmDialog,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { ROLE_WORDS } from "../actor-model.js";
import { ANSWER_ACCEPTED, useConfirmAct } from "../confirm-act.js";
import { useFormDialog } from "../desktop/use-form-dialog.js";
import { confirmFailure } from "../failure-report.js";
import { chunkInviteEmails, useInvitees, useSignedIn } from "../invitees.js";
import { useRefusalToast } from "./instant-writes.js";
import { replayMaskedError } from "./marks.js";

function roleOptions(owner: boolean): ChoiceOption<WorkspaceInvitation["role"]>[] {
  return INVITATION_ROLES.map((one) => {
    const ownerOnly = one === INVITATION_ROLE.ADMIN && !owner;

    return {
      value: one,
      label: ROLE_WORDS[one],
      detail: ownerOnly ? INVITE_ADMIN_OWNER_ONLY : INVITATION_ROLE_DETAIL[one],
      disabled: ownerOnly,
    };
  });
}

function refused(reason: string): ActionResult {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason };
}

export interface InviteAsk {
  ask: () => void;
  dialog: React.JSX.Element;
}

export function useInviteDialog({
  workspaceId,
  workspaceName,
  owner,
}: {
  workspaceId: string;
  workspaceName: string;
  owner: boolean;
}): InviteAsk {
  const invitees = useInvitees(useSignedIn()?.email);
  const [role, setRole] = useState<WorkspaceInvitation["role"]>(INVITATION_ROLE.MEMBER);
  const field = useRef<HTMLInputElement | null>(null);
  const refusalToast = useRefusalToast(FAILURE_SURFACE.WORKSPACE_INVITE);

  const { mutateAsync: inviteBatchAtOnce } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_INVITE_BATCH),
  );

  const invitedAtOnce = (asked: readonly string[]): Promise<ActionResult> => {
    const chunks = chunkInviteEmails(asked);

    if (chunks.length === 0) return Promise.resolve(ANSWER_ACCEPTED);

    const chosenRole = owner ? role : INVITATION_ROLE.MEMBER;

    void (async () => {
      const refusedAll: WorkspaceInviteRefused[] = [];
      let requestError: string | undefined;

      for (const chunk of chunks) {
        try {
          const answer = await inviteBatchAtOnce({
            workspaceId,
            emails: chunk,
            role: chosenRole,
          });

          refusedAll.push(...answer.refused);
        } catch (why) {
          requestError ??= why instanceof Error ? why.message : String(why);
        }
      }

      if (refusedAll.length > 0) {
        refusalToast(refused(workspaceInviteBatchRefusalWords(refusedAll, asked.length)));
      } else if (requestError !== undefined) {
        refusalToast(refused(requestError));
      }
    })();

    return Promise.resolve(ANSWER_ACCEPTED);
  };

  const inviting = useMutation({
    mutationKey: [ACT_KIND.WORKSPACE_INVITE_BATCH, workspaceId],
    mutationFn: invitedAtOnce,
  });

  const flight = useRef<Promise<ActionResult> | undefined>(undefined);

  const send = (): Promise<ActionResult> => {
    flight.current ??= inviting.mutateAsync(invitees.commit().pending).finally(() => {
      flight.current = undefined;
    });

    return flight.current;
  };

  const confirmAct = useConfirmAct(inviting, {
    send: send,
  });

  const confirm = useConfirmDialog(confirmAct, confirmFailure(FAILURE_SURFACE.WORKSPACE_INVITE));

  const form = useFormDialog(confirm, invitees.pending.length > 0);

  const dialog = (
    <Dialog
      open={form.open}
      title={INVITATION_WORDS.INVITE_TITLE(workspaceName)}
      titleReplayMasked
      busy={form.settling}
      refused={form.refusal !== undefined}
      initialFocus={field}
      onDismiss={form.dismiss}
      onExited={() => {
        invitees.clear();
        setRole(INVITATION_ROLE.MEMBER);
      }}
      actions={
        <DialogActions
          onCancel={form.dismiss}
          act={{
            verb: INVITATION_WORDS.SEND,
            tone: DIALOG_TONE.PRIMARY,
            running: INVITATION_WORDS.INVITING,
            ...form.act,
          }}
        />
      }
    >
      <Stack>
        <FormField label={INVITATION_WORDS.EMAILS} error={replayMaskedError(form.refusal)}>
          {(control) => (
            <ReplayPrivate>
              <EmailChipsField
                ref={field}
                field={control}
                chips={invitees.chips}
                typed={invitees.typed}
                onTyped={invitees.onTyped}
                placeholder={INVITATION_WORDS.EMAIL_PLACEHOLDER}
                disabled={form.settling}
                onSubmit={form.submit}
                onAdd={(typed) => {
                  const repeated = invitees.add(typed);

                  if (confirm.rejection !== undefined) confirm.ask();

                  return repeated;
                }}
                onRemove={(id) => {
                  invitees.remove(id);

                  if (confirm.rejection !== undefined) confirm.ask();
                }}
              />
            </ReplayPrivate>
          )}
        </FormField>
        <FormField label="Role">
          {(control) => (
            <ChoiceList<WorkspaceInvitation["role"]>
              legend="Role"
              describedBy={control["aria-describedby"]}
              options={roleOptions(owner)}
              value={[owner ? role : INVITATION_ROLE.MEMBER]}
              look={CHOICE_LOOK.MARKED}
              disabled={form.settling}
              onChange={(picked) => setRole(picked[0] ?? INVITATION_ROLE.MEMBER)}
            />
          )}
        </FormField>
      </Stack>
    </Dialog>
  );

  return {
    ask: () => {
      invitees.clear();
      setRole(INVITATION_ROLE.MEMBER);
      confirm.ask();
    },
    dialog,
  };
}
