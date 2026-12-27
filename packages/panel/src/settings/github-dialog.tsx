import {
  GITHUB_TOKEN_CREATE_URL,
  GITHUB_TOKEN_REJECTION,
  type GitHubTokenSummary,
  pastedTokenFits,
} from "@repo/features/github-token-wire";
import {
  GITHUB_TOKEN_DISCONNECT_QUESTION,
  GITHUB_TOKEN_WORDS,
  githubTokenLine,
  githubTokenProblemWords,
  githubTokenRejectionWords,
  githubTokenSaveRefusedWords,
} from "@repo/features/github-token-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import {
  ANNOUNCE,
  CONFIRM_LOSS,
  ConfirmDialog,
  DIALOG_SIZE,
  Dialog,
  DialogActions,
  OutsideLink,
  PasteSteps,
  SETTINGS_ROW_STATE,
  SettingsRowStateLine,
  useConfirmDialog,
  useMinute,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { mutationOptions, useMutation } from "@tanstack/react-query";
import { type ReactNode, useRef, useState } from "react";
import { sendAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { useConfirmAct } from "../confirm-act.js";
import type { MenuAction } from "../desktop/action-menu.js";
import { confirmFailure, refusedShown } from "../failure-report.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { rejectedWith, useRefusalToast } from "./instant-writes.js";

function Problem({ children }: { children: string }): React.JSX.Element {
  useAnnounceShown(ANNOUNCE.ALERT, children);

  return (
    <SettingsRowStateLine state={SETTINGS_ROW_STATE.ATTENTION}>{children}</SettingsRowStateLine>
  );
}

export function TokenFacts({
  token,
}: {
  token: GitHubTokenSummary & { readonly sending?: true };
}): React.JSX.Element {
  const now = useMinute();

  const status = token.sending === true ? undefined : githubTokenProblemWords(token.status);

  return (
    <>
      <ReplayPrivate>{githubTokenLine(token, now)}</ReplayPrivate>
      {status === undefined ? null : <Problem>{status}</Problem>}
    </>
  );
}

const TOKEN_REMOVE_MUTATION = mutationOptions({
  mutationKey: [ACT_KIND.GITHUB_TOKEN_REMOVE],
  mutationFn: (): Promise<ActionResult> =>
    sendAct(ACT_KIND.GITHUB_TOKEN_REMOVE, undefined)
      .catch(() => undefined)
      .then((answer): ActionResult => {
        if (answer === undefined || "failure" in answer) {
          return {
            status: ACTION_RESULT_STATUS.REJECTED,
            reason: GITHUB_TOKEN_WORDS.REMOVE_FAILED,
          };
        }

        return { status: ACTION_RESULT_STATUS.ACCEPTED };
      }),
});

export function useGitHubTokenDisconnect() {
  const removing = useMutation(TOKEN_REMOVE_MUTATION);
  const { mutateAsync: removeAtOnce } = useMutation(TOKEN_REMOVE_MUTATION);
  const refusalToast = useRefusalToast(FAILURE_SURFACE.GITHUB_TOKEN_REMOVE);

  const removalAct = useConfirmAct(removing, {
    send: () => {
      void removeAtOnce().then(refusalToast);

      return Promise.resolve(undefined);
    },
  });

  const removal = useConfirmDialog(removalAct, confirmFailure(FAILURE_SURFACE.GITHUB_TOKEN_REMOVE));

  return {
    act: {
      label: GITHUB_TOKEN_WORDS.DISCONNECT,
      icon: <GLYPH.DISCONNECT />,
      danger: true,
      disabled: removal.busy,
      onSelect: removal.ask,
    } satisfies MenuAction,
    question: (
      <ConfirmDialog
        open
        confirm={removal}
        question={{
          ...GITHUB_TOKEN_DISCONNECT_QUESTION,
          loss: CONFIRM_LOSS.IRREVERSIBLE,
        }}
      />
    ),
  };
}

export function useGitHubTokenSave(): (pasted: string) => Promise<string | undefined> {
  const { mutateAsync: sendGithubTokenSave } = useMutation(actMutation(ACT_KIND.GITHUB_TOKEN_SAVE));

  return (pasted) =>
    !pastedTokenFits(pasted)
      ? Promise.resolve(githubTokenRejectionWords(GITHUB_TOKEN_REJECTION.INVALID))
      : sendGithubTokenSave({ token: pasted }).then(
          githubTokenSaveRefusedWords,
          () => GITHUB_TOKEN_WORDS.SAVE_FAILED,
        );
}

export function GitHubTokenPaste({
  field,
  onSave,
}: {
  field?: React.RefObject<HTMLInputElement | null> | undefined;
  onSave: (token: string) => Promise<ReactNode>;
}): React.JSX.Element {
  const openLink = useOpenLink();
  const [pasted, setPasted] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<ReactNode>(undefined);

  const save = (value: string) => {
    const token = value.trim();

    if (token === "" || saving) return;
    setSaving(true);
    setProblem(undefined);
    void onSave(token).then((refused) => {
      setSaving(false);
      setProblem(refused);

      if (refused === undefined) setPasted("");
    });
  };

  return (
    <PasteSteps
      first={{
        title: GITHUB_TOKEN_WORDS.CREATE,
        body: (done) => (
          <OutsideLink href={GITHUB_TOKEN_CREATE_URL} open={openLink} onOpened={done}>
            {GITHUB_TOKEN_WORDS.OPEN}
          </OutsideLink>
        ),
      }}
      fieldRef={field}
      label={GITHUB_TOKEN_WORDS.PASTE}
      placeholder={GITHUB_TOKEN_WORDS.EXAMPLE}
      busy={saving}
      busyWords={GITHUB_TOKEN_WORDS.CHECKING}
      error={refusedShown(problem, FAILURE_SURFACE.GITHUB_TOKEN_SAVE)}
      value={pasted}
      onChange={(value) => {
        setPasted(value);
        setProblem(undefined);
      }}
      onSave={save}
    />
  );
}

export function GitHubTokenDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const save = useGitHubTokenSave();
  const field = useRef<HTMLInputElement | null>(null);
  const [saving, setSaving] = useState(false);
  const refusalToast = useRefusalToast(FAILURE_SURFACE.GITHUB_TOKEN_SAVE);

  const saveHeld = (token: string) => {
    if (pastedTokenFits(token)) {
      onClose();
      void save(token).then((refused) => {
        if (refused !== undefined) refusalToast(rejectedWith(refused));
      });

      return Promise.resolve(undefined);
    }

    setSaving(true);

    return save(token).finally(() => setSaving(false));
  };

  return (
    <Dialog
      open={open}
      title={GITHUB_TOKEN_WORDS.TITLE}
      size={DIALOG_SIZE.WIDE}
      busy={saving}
      initialFocus={field}
      onDismiss={() => {
        if (!saving) onClose();
      }}
      actions={<DialogActions busy={saving} onCancel={onClose} />}
    >
      <GitHubTokenPaste field={field} onSave={saveHeld} />
    </Dialog>
  );
}
