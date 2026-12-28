import {
  ACCOUNT_PROVIDER,
  type ACCOUNT_STATUS,
  type AccountSnapshot,
} from "@repo/credentials/snapshot";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { IRREVERSIBLE_WORDS, VERB } from "@repo/features/words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND, accountDeleteRefusalWords, accountDeleteWorkspacesWords } from "@repo/host/acts";
import { SETTINGS_SEARCH_ROW, searchAnchorProps } from "@repo/settings/settings-anchors";
import {
  BUTTON_VARIANT,
  Button,
  CONFIRM_LOSS,
  ConfirmDialog,
  OneLine,
  PROVIDER_MARK_SIZE,
  ProviderMark,
  SETTINGS_ROW_LEAD,
  SettingsActionRow,
  SettingsRow,
  SettingsSection,
  STATUS_TONE,
  TEXT_TONE,
  useConfirmDialog,
  usePhoneSettingsRows,
  wholeWordsHint,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { mutationOptions, useMutation } from "@tanstack/react-query";
import { sendAct } from "../act.js";
import { accountActor } from "../actor-model.js";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { useConfirmAct } from "../confirm-act.js";
import { confirmFailure } from "../failure-report.js";
import { showToast } from "../toast.js";
import { LeaveActRow } from "./leave-act-row.js";

const SIGN_OUT_FAILED = "Couldn't sign out.";

export async function signOutSayingFailure(onSignOut: () => Promise<void>): Promise<void> {
  try {
    await onSignOut();
  } catch (cause) {
    showToast({
      words: SIGN_OUT_FAILED,
      tone: STATUS_TONE.DANGER,
      failure: { surface: FAILURE_SURFACE.ACCOUNT_SIGN_OUT, cause },
    });
  }
}

const ACCOUNT_DELETE_MUTATION = mutationOptions({
  mutationKey: [ACT_KIND.ACCOUNT_DELETE],
  mutationFn: (): Promise<ActionResult> =>
    sendAct(ACT_KIND.ACCOUNT_DELETE, undefined).then(
      () => ({ status: ACTION_RESULT_STATUS.ACCEPTED }),
      (cause: unknown) => ({
        status: ACTION_RESULT_STATUS.REJECTED,
        reason: accountDeleteRefusalWords(cause),
      }),
    ),
});

export function AccountSection({
  account,
  workspaces,
  workspacesRead = false,
  listFailed = false,
  onSignOut,
  children,
}: {
  account: Extract<AccountSnapshot, { status: typeof ACCOUNT_STATUS.SIGNED_IN }>;
  workspaces?: readonly Workspace[] | undefined;
  workspacesRead?: boolean;
  listFailed?: boolean;
  onSignOut: () => Promise<void>;
  children?: React.ReactNode;
}): React.JSX.Element {
  const listKnown = workspacesRead && !listFailed;
  const goneWith = accountDeleteWorkspacesWords(workspaces, listKnown);
  const signOut = useAsyncAction(rejectionWords);
  const deleting = useMutation(ACCOUNT_DELETE_MUTATION);

  const deletionAct = useConfirmAct(deleting, {
    send: () => deleting.mutateAsync(),
  });

  const deletion = useConfirmDialog(deletionAct, confirmFailure(FAILURE_SURFACE.ACCOUNT_DELETE));

  const phone = usePhoneSettingsRows();
  const signOutAnchor = searchAnchorProps(SETTINGS_SEARCH_ROW.SIGN_OUT);
  const signOutNow = () => void signOut.run(() => signOutSayingFailure(onSignOut));

  return (
    <>
      <SettingsSection>
        <div {...(phone ? undefined : signOutAnchor)}>
          <SettingsRow
            lead={SETTINGS_ROW_LEAD.FACE}
            leading={
              <ReplayPrivate>
                <ActorMark actor={accountActor(account)} size={ACTOR_SIZE.CARD} />
              </ReplayPrivate>
            }
            label={
              <OneLine hint={wholeWordsHint(account.email)}>
                <ReplayPrivate>{account.email}</ReplayPrivate>
              </OneLine>
            }
            description={
              <span className="inline-flex flex-wrap items-center gap-ui-4 whitespace-nowrap">
                Signed in with
                <ProviderMark provider={account.provider} size={PROVIDER_MARK_SIZE.CAPTION} />
                {account.provider === ACCOUNT_PROVIDER.GITHUB ? "GitHub" : "Google"}
              </span>
            }
          >
            {phone
              ? undefined
              : () => (
                  <Button
                    variant={BUTTON_VARIANT.OUTLINE}
                    busy={signOut.running}
                    busyLabel="Signing out"
                    disabled={deletion.busy}
                    onClick={signOutNow}
                  >
                    {VERB.SIGN_OUT}
                  </Button>
                )}
          </SettingsRow>
        </div>
      </SettingsSection>
      {children}
      {phone ? (
        <SettingsSection>
          <div {...signOutAnchor}>
            <SettingsActionRow
              label={VERB.SIGN_OUT}
              tone={TEXT_TONE.DANGER}
              busy={signOut.running}
              busyLabel="Signing out"
              disabled={deletion.busy}
              onPress={signOutNow}
            />
          </div>
        </SettingsSection>
      ) : null}
      <SettingsSection>
        <div {...searchAnchorProps(SETTINGS_SEARCH_ROW.DELETE_ACCOUNT)}>
          <LeaveActRow
            label="Delete account"
            press="Delete"
            busy={deletion.busy}
            busyLabel="Deleting the account"
            disabled={signOut.running}
            onPress={deletion.ask}
          />
        </div>
        <ConfirmDialog
          open
          confirm={deletion}
          gate={account.email}
          question={{
            title: `Delete the account ${account.email}?`,
            body: goneWith === undefined ? IRREVERSIBLE_WORDS : `${IRREVERSIBLE_WORDS} ${goneWith}`,
            verb: "Delete account",
            running: "Deleting account",
            loss: CONFIRM_LOSS.IRREVERSIBLE,
            titleReplayMasked: true,
            bodyReplayMasked: listKnown && goneWith !== undefined,
          }}
        />
      </SettingsSection>
    </>
  );
}
