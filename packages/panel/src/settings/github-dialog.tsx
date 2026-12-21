import {
  GITHUB_TOKEN_CREATE_URL,
  GITHUB_TOKEN_REJECTION,
  GITHUB_TOKEN_STATUS,
  type GitHubTokenRejection,
  type GitHubTokenStatus,
  type GitHubTokenSummary,
  pastedTokenFits,
} from "@repo/features/github-token-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { dayText } from "@repo/features/time-format";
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
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { mutationOptions, useMutation } from "@tanstack/react-query";
import { type ReactNode, useRef, useState } from "react";
import { sendAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { sameAnswer, useConfirmAct } from "../confirm-act.js";
import type { MenuAction } from "../desktop/action-menu.js";
import { confirmFailure, refusedShown } from "../failure-report.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { rejectedWith, useRefusalToast } from "./instant-writes.js";

const PASTE_WORDS = {
  CREATE: "Create a classic token",
  OPEN: "Open GitHub",
  LABEL: "Paste the token",
  RUNNING: "Checking the token",
} as const;

const LINE = {
  SAVE_FAILED: "The token could not be saved. Try again.",
  REMOVE_FAILED: "The token could not be removed. Try again.",
} as const;

function rejectionLabel(rejection: GitHubTokenRejection): string {
  switch (rejection) {
    case GITHUB_TOKEN_REJECTION.FINE_GRAINED:
      return "This isn't a classic token. Create a classic token and paste that.";
    case GITHUB_TOKEN_REJECTION.INVALID:
      return "GitHub rejected this token. Check that you copied all of it, or create a new one.";
    case GITHUB_TOKEN_REJECTION.NO_REPO_SCOPE:
      return "This token is missing the repo scope. Create a new token with repo ticked.";
    case GITHUB_TOKEN_REJECTION.UNREACHABLE:
      return "GitHub could not be reached. Try again.";
    case GITHUB_TOKEN_REJECTION.TOO_MANY_TRIES:
      return "Too many tokens tried in the last hour. Try again later.";
  }
}

function statusLabel(status: GitHubTokenStatus): string | undefined {
  switch (status) {
    case GITHUB_TOKEN_STATUS.VERIFIED:
      return undefined;
    case GITHUB_TOKEN_STATUS.INVALID:
      return "GitHub rejected this token. Disconnect it and add a new one.";
    case GITHUB_TOKEN_STATUS.UNREADABLE:
      return "Can no longer be read. Disconnect it and add it again.";
  }
}

function Problem({ children }: { children: string }): React.JSX.Element {
  useAnnounceShown(ANNOUNCE.ALERT, children);

  return (
    <SettingsRowStateLine state={SETTINGS_ROW_STATE.ATTENTION}>{children}</SettingsRowStateLine>
  );
}

function expiryLine(expiresAt: number | null, now: number): string {
  if (expiresAt === null) return "No expiry";

  return `${expiresAt <= now ? "Expired" : "Expires"} ${dayText(expiresAt)}`;
}

export function TokenFacts({
  token,
}: {
  token: GitHubTokenSummary & { readonly sending?: true };
}): React.JSX.Element {
  const now = useMinute();

  if (token.sending === true) {
    return <ReplayMask>{`${PASTE_WORDS.RUNNING} ending ${token.hint}`}</ReplayMask>;
  }

  const status = statusLabel(token.status);

  return (
    <>
      <ReplayMask>{expiryLine(token.expiresAt, now)}</ReplayMask>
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
          return { status: ACTION_RESULT_STATUS.REJECTED, reason: LINE.REMOVE_FAILED };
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
    answered: sameAnswer,
  });

  const removal = useConfirmDialog(
    { subject: true, surfaceOpen: true },
    removalAct,
    confirmFailure(FAILURE_SURFACE.GITHUB_TOKEN_REMOVE),
  );

  return {
    act: {
      label: "Disconnect",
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
          title: "Disconnect your GitHub token?",
          body: `${PRODUCT_NAME} deletes the token it holds, and your pull requests stop using it until you add one again.`,
          verb: "Disconnect token",
          running: "Disconnecting",
          loss: CONFIRM_LOSS.IRREVERSIBLE,
          replayUnmasked: true,
        }}
      />
    ),
  };
}

export function useGitHubTokenSave(): (pasted: string) => Promise<string | undefined> {
  const { mutateAsync: sendGithubTokenSave } = useMutation(actMutation(ACT_KIND.GITHUB_TOKEN_SAVE));

  return (pasted) =>
    !pastedTokenFits(pasted)
      ? Promise.resolve(rejectionLabel(GITHUB_TOKEN_REJECTION.INVALID))
      : sendGithubTokenSave({ token: pasted })
          .catch(() => undefined)
          .then((answer) => {
            if (answer === undefined || "failure" in answer) return LINE.SAVE_FAILED;

            return answer.rejected === undefined ? undefined : rejectionLabel(answer.rejected);
          });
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
        title: PASTE_WORDS.CREATE,
        body: (done) => (
          <OutsideLink href={GITHUB_TOKEN_CREATE_URL} open={openLink} onOpened={done}>
            {PASTE_WORDS.OPEN}
          </OutsideLink>
        ),
      }}
      fieldRef={field}
      label={PASTE_WORDS.LABEL}
      placeholder="ghp_…"
      busy={saving}
      busyWords={PASTE_WORDS.RUNNING}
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
  onExited,
}: {
  open: boolean;
  onClose: () => void;
  onExited: () => void;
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
      title="Personal access token"
      size={DIALOG_SIZE.WIDE}
      replayUnmasked
      busy={saving}
      initialFocus={field}
      onDismiss={() => {
        if (!saving) onClose();
      }}
      onExited={onExited}
      actions={<DialogActions busy={saving} onCancel={onClose} />}
    >
      <GitHubTokenPaste field={field} onSave={saveHeld} />
    </Dialog>
  );
}
