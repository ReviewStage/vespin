import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  INVITATION_ROLE,
  type WorkspaceInvitation,
} from "@repo/features/workspace-invitation-wire";
import {
  INVITATION_ROLE_DETAIL,
  INVITATION_ROLES,
  INVITE_ADMIN_OWNER_ONLY,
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
import { ROLE_WORDS } from "@repo/ui/actor-model";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { sendAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { sameAnswer, useConfirmAct } from "../confirm-act.js";
import { useFormDialog } from "../desktop/use-form-dialog.js";
import { confirmFailure } from "../failure-report.js";
import { useInvitees, useSignedIn } from "../invitees.js";
import { DRAWN_AT_ONCE, useInstantWorkspaceWrites, useRefusalToast } from "./instant-writes.js";
import { replayMaskedError } from "./marks.js";

/**
 * invite-dialog.tsx -- Members' Invite: the card that invites one address or several, as a member or, for the owner, an admin.
 *
 * The addresses are typed or pasted into one field of chips (`invitees.ts`),
 * so a list pasted from anywhere lands whole, each checked as the service
 * reads it as it lands, one that is no address marked with why and simply
 * left unsent, as Slack leaves one. Then each to send is
 * invited in turn, one act at a time; one refused stops the run there, the
 * card saying why with that address and those after it left in the field
 * for another try, the ones before it already invited and listed under the
 * members. Under Instant surfaces the card goes at once instead: each
 * address is drawn pending in the list as it is asked, and one refused, its
 * row taken back, is said in a toast. The role is
 * chosen from a list that says what each one may do, Member first, as most
 * workspace tools offer it. Every reader sees both roles: only the owner
 * invites an admin, so an admin's card shows Admin stepped back with why
 * rather than hiding the choice.
 */

/** The role options the card offers its reader, Admin unavailable unless the reader is the `owner`. */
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

/** Members' Invite: the press that opens the card, and the card. */
export interface InviteAsk {
  ask: () => void;
  dialog: React.JSX.Element;
}

/** The Invite card for `workspaceName`, Admin offered only where the reader is the `owner`. */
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
  const instant = useInstantWorkspaceWrites(workspaceId);
  const refusalToast = useRefusalToast(FAILURE_SURFACE.WORKSPACE_INVITE);
  const { mutateAsync: inviteAtOnce } = useMutation(actMutation(ACT_KIND.WORKSPACE_INVITE));

  // Note that each address is drawn pending in the list by the host as it is asked, so the card goes at once and an invite refused, its row taken back, is said in a toast.
  const invitedAtOnce = (asked: readonly string[]): Promise<ActionResult> => {
    for (const email of asked) {
      void inviteAtOnce({
        workspaceId,
        email,
        role: owner ? role : INVITATION_ROLE.MEMBER,
      }).catch((refusal: Error) => refusalToast(refused(refusal.message)));
    }

    return Promise.resolve(DRAWN_AT_ONCE);
  };

  // Note that the run reads the addresses it was asked with, one invite
  // after another through the port, and leaves in the field only those it
  // did not invite, so a retry sends none twice.
  const inviting = useMutation({
    mutationKey: [ACT_KIND.WORKSPACE_INVITE, workspaceId],
    mutationFn: (asked: readonly string[]): Promise<ActionResult> =>
      instant
        ? invitedAtOnce(asked)
        : asked.reduce<Promise<ActionResult>>(
            (before, email, index) =>
              before.then((result) =>
                result.status !== ACTION_RESULT_STATUS.ACCEPTED
                  ? result
                  : sendAct(ACT_KIND.WORKSPACE_INVITE, {
                      workspaceId,
                      email,
                      // Note that a reader no longer the owner invites a member, whatever the bar last held.
                      role: owner ? role : INVITATION_ROLE.MEMBER,
                    }).then(
                      () => result,
                      (refusal: Error) => {
                        invitees.keep(asked.slice(index));

                        return refused(refusal.message);
                      },
                    ),
              ),
            Promise.resolve({ status: ACTION_RESULT_STATUS.ACCEPTED }),
          ),
  });

  // Note that a second press joins the run under way rather than starting
  // another, because it can land before the render that stills the act.
  const flight = useRef<Promise<ActionResult> | undefined>(undefined);

  const send = (): Promise<ActionResult> => {
    flight.current ??= inviting.mutateAsync(invitees.commit().pending).finally(() => {
      flight.current = undefined;
    });

    return flight.current;
  };

  const confirmAct = useConfirmAct(inviting, {
    send: send,
    answered: sameAnswer,
  });

  const confirm = useConfirmDialog(
    { subject: true, surfaceOpen: true },
    confirmAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_INVITE),
  );

  const form = useFormDialog(confirm, invitees.pending.length > 0);

  const dialog = (
    <Dialog
      open={form.open}
      title={`Invite to ${workspaceName}`}
      // Note that its own words show in a screen recording, but its title, which names the workspace, and a refusal, which can quote an address, stay masked.
      replayUnmasked
      titleReplayMasked
      busy={form.settling}
      refused={form.refusal !== undefined}
      initialFocus={field}
      onDismiss={form.dismiss}
      // Note that the addresses are let go once the card has faded, so the words stay while it goes.
      onExited={() => {
        invitees.clear();
        setRole(INVITATION_ROLE.MEMBER);
      }}
      actions={
        <DialogActions
          onCancel={form.dismiss}
          act={{
            verb: "Invite",
            tone: DIALOG_TONE.PRIMARY,
            running: "Inviting",
            ...form.act,
          }}
        />
      }
    >
      <Stack>
        <FormField label="Email addresses" error={replayMaskedError(form.refusal)}>
          {(control) => (
            // Note that the addresses are a person's words drawn as chips, so they stay masked in a screen recording.
            <ReplayMask>
              <EmailChipsField
                ref={field}
                field={control}
                chips={invitees.chips}
                typed={invitees.typed}
                onTyped={invitees.onTyped}
                placeholder="name@example.com"
                disabled={form.settling}
                onSubmit={form.submit}
                // Note that a refusal alone holds the card up, so a change to the addresses asks the question again rather than clearing it.
                onAdd={(typed) => {
                  invitees.add(typed);

                  if (confirm.rejection !== undefined) confirm.ask();
                }}
                onRemove={(id) => {
                  invitees.remove(id);

                  if (confirm.rejection !== undefined) confirm.ask();
                }}
              />
            </ReplayMask>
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
