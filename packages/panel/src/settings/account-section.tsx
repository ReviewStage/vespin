import type { AccountSnapshot } from "@repo/credentials/snapshot";
import {
  ACCOUNT_PROVIDER,
  type ACCOUNT_STATUS,
  signedInAccountId,
} from "@repo/credentials/snapshot";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { IRREVERSIBLE_WORDS, VERB } from "@repo/features/words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND, accountDeleteRefusalWords, accountDeleteWorkspacesWords } from "@repo/host/acts";
import { SETTINGS_SEARCH_ROW, searchAnchorProps } from "@repo/settings/settings-anchors";
import {
  BUTTON_VARIANT,
  Button,
  CONFIRM_LOSS,
  ConfirmDialog,
  ErrorState,
  OneLine,
  PROVIDER_MARK_SIZE,
  ProviderMark,
  SETTINGS_ROW_LEAD,
  SettingsRow,
  SettingsSection,
  STATUS_TONE,
  useConfirmDialog,
  wholeWordsHint,
} from "@repo/ui";
import { accountActor } from "@repo/ui/actor-model";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { mutationOptions, useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { sendAct } from "../act.js";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { sameAnswer, useConfirmAct } from "../confirm-act.js";
import { confirmFailure, failureShown } from "../failure-report.js";
import { githubTokenQuery, githubTokenRetryMutation } from "../live-reads.js";
import { showToast } from "../toast.js";
import { GitHubTokenDialog, TokenFacts, useGitHubTokenDisconnect } from "./github-dialog.js";
import { MenuRow } from "./menu-row.js";

const TOKEN_LABEL = "GitHub personal access token";

const TOKEN_READ_FAILED = "Couldn't load the token.";

const SIGN_OUT_FAILED = "The account could not be signed out. Try again.";

export async function signOutSayingFailure(onSignOut: () => Promise<void>): Promise<void> {
  try {
    await onSignOut();
  } catch (cause) {
    showToast({
      words: SIGN_OUT_FAILED,
      replayUnmasked: true,
      tone: STATUS_TONE.DANGER,
      failure: { surface: FAILURE_SURFACE.ACCOUNT_SIGN_OUT, cause },
    });
  }
}

function GitHubTokenRow({ accountId }: { accountId: string | undefined }): React.JSX.Element {
  const read = useQuery(githubTokenQuery(accountId));
  const retry = useMutation(githubTokenRetryMutation());
  const token = read.data?.token;
  const [adding, setAdding] = useState(false);
  const disconnect = useGitHubTokenDisconnect();
  const kept = Boolean(token);
  useEffect(() => {
    if (kept) setAdding(false);
  }, [kept]);

  return (
    <div {...searchAnchorProps(SETTINGS_SEARCH_ROW.GITHUB_ACCESS)}>
      <MenuRow
        thing={TOKEN_LABEL}
        actions={token ? [disconnect.act] : []}
        row={{
          lead: SETTINGS_ROW_LEAD.FACE,
          leading: (
            <ProviderMark provider={INTEGRATION_PROVIDER.GITHUB} size={PROVIDER_MARK_SIZE.ROW} />
          ),
          label: <OneLine hint={wholeWordsHint(TOKEN_LABEL)}>{TOKEN_LABEL}</OneLine>,
          description: token ? <TokenFacts token={token} /> : undefined,
          control:
            token === null ? (
              <Button variant={BUTTON_VARIANT.OUTLINE} onClick={() => setAdding(true)}>
                Add
              </Button>
            ) : undefined,
          below: read.isError ? (
            <ErrorState
              failure={failureShown({
                surface: FAILURE_SURFACE.ACCOUNT_TOKEN_READ,
                cause: read.error ?? FAILURE_CONDITION.UNREAD,
              })}
              onRetry={() => retry.mutate()}
            >
              {TOKEN_READ_FAILED}
            </ErrorState>
          ) : undefined,
        }}
      />
      {token ? disconnect.question : null}
      {token === null ? (
        <GitHubTokenDialog
          open={adding}
          onClose={() => setAdding(false)}
          onExited={() => setAdding(false)}
        />
      ) : null}
    </div>
  );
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
    answered: sameAnswer,
  });

  const deletion = useConfirmDialog(
    { subject: true, surfaceOpen: true },
    deletionAct,
    confirmFailure(FAILURE_SURFACE.ACCOUNT_DELETE),
  );

  return (
    <>
      <SettingsSection>
        <div {...searchAnchorProps(SETTINGS_SEARCH_ROW.SIGN_OUT)}>
          <SettingsRow
            lead={SETTINGS_ROW_LEAD.FACE}
            leading={
              <ReplayMask>
                <ActorMark actor={accountActor(account)} size={ACTOR_SIZE.CARD} />
              </ReplayMask>
            }
            label={
              <OneLine hint={wholeWordsHint(account.email)}>
                <ReplayMask>{account.email}</ReplayMask>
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
            {() => (
              <Button
                variant={BUTTON_VARIANT.OUTLINE}
                busy={signOut.running}
                busyLabel="Signing out"
                disabled={deletion.busy}
                onClick={() => void signOut.run(() => signOutSayingFailure(onSignOut))}
              >
                {VERB.SIGN_OUT}
              </Button>
            )}
          </SettingsRow>
        </div>
        <GitHubTokenRow key={account.id} accountId={signedInAccountId(account)} />
      </SettingsSection>
      {children}
      <SettingsSection>
        <div {...searchAnchorProps(SETTINGS_SEARCH_ROW.DELETE_ACCOUNT)}>
          <SettingsRow label="Delete account">
            {() => (
              <Button
                variant={BUTTON_VARIANT.DANGER_OUTLINE}
                busy={deletion.busy}
                busyLabel="Deleting the account"
                disabled={signOut.running}
                onClick={deletion.ask}
              >
                Delete
              </Button>
            )}
          </SettingsRow>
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
            replayUnmasked: true,
            titleReplayMasked: true,
            bodyReplayMasked: listKnown && goneWith !== undefined,
          }}
        />
      </SettingsSection>
    </>
  );
}
