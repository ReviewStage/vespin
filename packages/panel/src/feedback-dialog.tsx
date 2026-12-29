import { ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import type { FileChip } from "@repo/features/attachment-model";
import {
  accountSender,
  CONNECTION_REQUEST_WORDS,
  draftHasWords,
  draftSubmission,
  FEEDBACK_COPY,
  FEEDBACK_KIND,
  FEEDBACK_KIND_CHOICES,
  FEEDBACK_LIMITS,
  FEEDBACK_WORDS,
  type FeedbackDraft,
  type FeedbackImage,
  type FeedbackKind,
  type FeedbackSender,
  type FeedbackSignature,
  type FeedbackWorkspace,
  FRESH_FEEDBACK_DRAFT,
  feedbackSignature,
  senderCredit,
  senderEmailInvalid,
} from "@repo/features/feedback";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { pasteCutWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { feedbackTitle } from "@repo/settings/experimental-page";
import {
  AVATAR_SIZE,
  Avatar,
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChoiceBar,
  COMPOSER_LOOK,
  ComposerBody,
  ComposerFoot,
  ComposerFrame,
  type ComposerNote,
  DIALOG_SIZE,
  Dialog,
  DROP_LEAVE,
  DROP_PAYLOAD,
  ErrorLine,
  Separator,
  TEXT_AREA_LOOK,
  TEXT_ELEMENT,
  TEXT_FIELD_SIZE,
  TEXT_FIELD_TYPE,
  TEXT_FIELD_WIDTH,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextArea,
  TextField,
  useDropTarget,
} from "@repo/ui";
import { inputProblem, UNREPORTED } from "@repo/ui/reported-failure";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useStateWithRef } from "@repo/ui/use-state-with-ref";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { actMutation } from "./act-mutations.js";
import { enterKeyHint, enterSubmitKey } from "./enter-sends.js";
import { failureShown } from "./failure-report.js";
import { encodeImage } from "./feedback-images.js";
import type { FeedbackFeature } from "./open-feedback.js";
import { imageFiles } from "./picture-files.js";
import { AttachFilesButton } from "./tasks/attach-files-button.js";
import { AttachedFileChips } from "./tasks/attached-file-chips.js";

interface Rejection {
  readonly words: string;
  readonly input: boolean;
}

const MESSAGE_ROWS = 5;

const DRAFT_SLOT = { NOTE: "note", CONNECTION: "connection" } as const;

type DraftSlot = (typeof DRAFT_SLOT)[keyof typeof DRAFT_SLOT];

const KIND_SLOT = {
  [FEEDBACK_KIND.FEEDBACK]: DRAFT_SLOT.NOTE,
  [FEEDBACK_KIND.PROMPT]: DRAFT_SLOT.NOTE,
  [FEEDBACK_KIND.CONNECTION]: DRAFT_SLOT.CONNECTION,
} satisfies Record<FeedbackKind, DraftSlot>;

interface EditedSender extends FeedbackSender {
  readonly accountId: string | undefined;
}

interface DialogDraft extends FeedbackDraft {
  readonly editedSender?: EditedSender | undefined;
}

type FeedbackDrafts = Readonly<Record<DraftSlot, DialogDraft>>;

const FRESH_DRAFTS = {
  [DRAFT_SLOT.NOTE]: FRESH_FEEDBACK_DRAFT,
  [DRAFT_SLOT.CONNECTION]: FRESH_FEEDBACK_DRAFT,
} satisfies FeedbackDrafts;

function accountSignature(account: AccountSnapshot | undefined): FeedbackSignature | undefined {
  return feedbackSignature(account?.status === ACCOUNT_STATUS.SIGNED_IN ? account : undefined);
}

function dialogTitle(kind: FeedbackKind, about: FeedbackFeature | undefined): string {
  return kind === FEEDBACK_KIND.CONNECTION
    ? CONNECTION_REQUEST_WORDS.TITLE
    : feedbackTitle(about?.name);
}

function kindChosen(kind: FeedbackKind, about: FeedbackFeature | undefined): boolean {
  return about === undefined && kind !== FEEDBACK_KIND.CONNECTION;
}

function feedbackImageChip({ name, mediaType, base64 }: FeedbackImage): FileChip {
  return { name, mediaType, url: `data:${mediaType};base64,${base64}` };
}

async function takenImages(
  files: readonly File[],
  room: number,
): Promise<{ images: FeedbackImage[]; refusal?: string }> {
  const images: FeedbackImage[] = [];
  let unreadable: string | undefined;

  for (const file of files.slice(0, Math.max(0, room))) {
    const read = await encodeImage(file);

    if ("image" in read) images.push(read.image);
    else unreadable ??= read.unreadable ?? FEEDBACK_WORDS.UNREADABLE;
  }

  if (unreadable !== undefined) return { images, refusal: unreadable };

  if (files.length > room) return { images, refusal: FEEDBACK_WORDS.FULL };

  return { images };
}

function composerNote(rejection: Rejection | undefined, cut: boolean): ComposerNote | undefined {
  if (rejection !== undefined) {
    return {
      words: rejection.words,
      failure: rejection.input
        ? UNREPORTED.INPUT
        : failureShown({
            surface: FAILURE_SURFACE.FEEDBACK_SEND,
            cause: FAILURE_CONDITION.REFUSED,
            refused: true,
          }),
    };
  }

  return cut
    ? { words: pasteCutWords(FEEDBACK_LIMITS.MESSAGE_MAX_LENGTH), failure: UNREPORTED.INPUT }
    : undefined;
}

function SenderRow({
  sender,
  account,
  workspace,
  emailRefused,
  emailField,
  busy,
  onChange,
  onEmailLeft,
  onSend,
}: {
  sender: FeedbackSender;
  account: AccountSnapshot | undefined;
  workspace: FeedbackWorkspace | undefined;
  emailRefused: boolean;
  emailField: React.Ref<HTMLInputElement>;
  busy: boolean;
  onChange: (next: Partial<FeedbackSender>) => void;
  onEmailLeft: () => void;
  onSend: () => void;
}): React.JSX.Element {
  const errorId = useId();
  const signedIn = account?.status === ACCOUNT_STATUS.SIGNED_IN ? account : undefined;
  const shownName = sender.name.trim() || sender.email.trim();

  return (
    <ReplayPrivate>
      <div className="feedback-dialog-from flex min-w-0 items-start gap-ui-12 text-body pointer-coarse:text-touch">
        <span className="flex-none text-muted-foreground">{FEEDBACK_WORDS.FROM}</span>
        <div className="flex min-w-0 flex-1 items-start gap-ui-8">
          <span className="flex h-lh flex-none items-center">
            <Avatar
              name={shownName}
              id={signedIn?.id ?? FEEDBACK_WORDS.FROM}
              src={shownName === "" ? undefined : signedIn?.pictureUrl}
              size={AVATAR_SIZE.INLINE}
              decorative
            />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-tight-gap">
            <div className="flex min-w-0 flex-wrap items-center gap-x-ui-8">
              <div className="flex min-h-lh min-w-0 items-center">
                <TextField
                  label={FEEDBACK_WORDS.NAME}
                  size={TEXT_FIELD_SIZE.INLINE}
                  width={TEXT_FIELD_WIDTH.FIT}
                  placeholder={FEEDBACK_WORDS.NAME_PLACEHOLDER}
                  maxLength={FEEDBACK_LIMITS.NAME_MAX_LENGTH}
                  autoCorrect={false}
                  spellCheck={false}
                  disabled={busy}
                  value={sender.name}
                  onChange={(name) => onChange({ name })}
                  onEnter={onSend}
                />
              </div>
              <div className="flex min-h-lh min-w-0 grow items-center text-muted-foreground">
                <TextField
                  ref={emailField}
                  label={FEEDBACK_WORDS.EMAIL}
                  type={TEXT_FIELD_TYPE.EMAIL}
                  size={TEXT_FIELD_SIZE.INLINE}
                  width={TEXT_FIELD_WIDTH.FIT}
                  placeholder={FEEDBACK_WORDS.EMAIL_PLACEHOLDER}
                  maxLength={FEEDBACK_LIMITS.EMAIL_MAX_LENGTH}
                  autoCorrect={false}
                  spellCheck={false}
                  disabled={busy}
                  invalid={emailRefused}
                  describedBy={emailRefused ? errorId : undefined}
                  value={sender.email}
                  onChange={(email) => onChange({ email })}
                  onBlur={onEmailLeft}
                  onEnter={onSend}
                />
              </div>
              {workspace === undefined || shownName === "" ? null : (
                <Text
                  as={TEXT_ELEMENT.SPAN}
                  variant={TEXT_VARIANT.CAPTION}
                  tone={TEXT_TONE.MUTED}
                  truncate
                >
                  {`${workspace.name} workspace`}
                </Text>
              )}
            </div>
            <ErrorLine
              id={errorId}
              error={inputProblem(emailRefused ? FEEDBACK_WORDS.EMAIL_INVALID : undefined)}
            />
          </div>
        </div>
      </div>
    </ReplayPrivate>
  );
}

export function FeedbackDialog({
  kind,
  about,
  workspace,
  account,
  onKind,
  onClose,
}: {
  kind: FeedbackKind | undefined;
  about?: FeedbackFeature | undefined;
  workspace?: FeedbackWorkspace | undefined;
  account: AccountSnapshot | undefined;
  onKind: (kind: FeedbackKind) => void;
  onClose: () => void;
}): React.JSX.Element | null {
  const { mutateAsync: sendFeedback } = useMutation(actMutation(ACT_KIND.FEEDBACK_SEND));
  const [drafts, setDrafts, latestDrafts] = useStateWithRef<FeedbackDrafts>(FRESH_DRAFTS);

  const discards = useRef<Record<DraftSlot, number>>({
    [DRAFT_SLOT.NOTE]: 0,
    [DRAFT_SLOT.CONNECTION]: 0,
  });

  const slot = kind === undefined ? undefined : KIND_SLOT[kind];
  const shownSlot = useRef(slot);
  shownSlot.current = slot;
  const [busy, setBusy, latestBusy] = useStateWithRef(false);
  const [rejection, setRejection] = useState<Rejection>();
  const [cutWords, setCutWords] = useState<string>();

  const fileDrop = useDropTarget(
    (dropped) => {
      if (dropped.kind === DROP_PAYLOAD.FILES) void attach(imageFiles(dropped.files));
    },
    { leave: DROP_LEAVE.WINDOW },
  );

  const open = kind !== undefined;
  const field = useRef<HTMLTextAreaElement | null>(null);
  const titleId = useId();
  const emailField = useRef<HTMLInputElement | null>(null);
  const [emailLeft, setEmailLeft] = useState(false);
  const signature = accountSignature(account);

  const draftAbout = useRef<Record<DraftSlot, string | undefined>>({
    [DRAFT_SLOT.NOTE]: undefined,
    [DRAFT_SLOT.CONNECTION]: undefined,
  });

  const subject = kind === FEEDBACK_KIND.CONNECTION ? workspace?.id : about?.flag;

  useLayoutEffect(() => {
    if (slot === undefined || draftAbout.current[slot] === subject) return;
    draftAbout.current[slot] = subject;
    discards.current[slot] += 1;
    setDrafts({ ...latestDrafts(), [slot]: FRESH_FEEDBACK_DRAFT });
  }, [slot, subject, latestDrafts, setDrafts]);

  useEffect(() => {
    if (!open) fileDrop.clear();
  }, [open]);

  const draft = drafts[slot ?? DRAFT_SLOT.NOTE];

  const accountId = account?.status === ACCOUNT_STATUS.SIGNED_IN ? account.id : undefined;

  const senderOf = ({ editedSender }: DialogDraft): FeedbackSender =>
    editedSender !== undefined && editedSender.accountId === accountId
      ? { name: editedSender.name, email: editedSender.email }
      : accountSender(signature);

  const writeDraft = (of: DraftSlot, next: DialogDraft) => {
    setDrafts({ ...latestDrafts(), [of]: next });
  };

  const discardDraft = (of: DraftSlot) => {
    discards.current[of] += 1;
    writeDraft(of, FRESH_FEEDBACK_DRAFT);
  };

  const changeDraft = (next: Partial<DialogDraft>) => {
    if (slot === undefined) return;
    writeDraft(slot, { ...latestDrafts()[slot], ...next });
    setRejection(undefined);
  };

  const noteCutPaste = (box: HTMLTextAreaElement, pasted: string) => {
    const kept = box.value.slice(0, box.selectionStart) + box.value.slice(box.selectionEnd);
    const room = FEEDBACK_LIMITS.MESSAGE_MAX_LENGTH - kept.length;
    const text = pasted.replaceAll("\r\n", "\n");

    if (text.length <= room) return;
    setCutWords(
      box.value.slice(0, box.selectionStart) +
        text.slice(0, room) +
        box.value.slice(box.selectionEnd),
    );
  };

  const close = () => {
    if (slot === undefined || latestBusy()) return;

    if (!draftHasWords(latestDrafts()[slot])) discardDraft(slot);
    setRejection(undefined);
    onClose();
  };

  const attach = async (files: readonly File[]) => {
    if (slot === undefined || files.length === 0 || latestBusy()) return;
    const of = slot;
    const discarded = discards.current[of];

    const taken = await takenImages(
      files,
      FEEDBACK_LIMITS.MAX_IMAGES - latestDrafts()[of].images.length,
    );

    if (discards.current[of] !== discarded || latestBusy()) return;
    const current = latestDrafts()[of];
    writeDraft(of, {
      ...current,
      images: [...current.images, ...taken.images].slice(0, FEEDBACK_LIMITS.MAX_IMAGES),
    });

    if (shownSlot.current === of) {
      setRejection(taken.refusal === undefined ? undefined : { words: taken.refusal, input: true });
    }
  };

  const send = async () => {
    if (kind === undefined || slot === undefined) return;
    const current = latestDrafts()[slot];

    if (latestBusy() || !draftHasWords(current)) return;
    const sender = senderOf(current);

    if (senderEmailInvalid(sender)) {
      setEmailLeft(true);
      emailField.current?.focus();

      return;
    }

    setBusy(true);
    setRejection(undefined);

    const refusal = await sendFeedback({
      submission: draftSubmission(kind, current, senderCredit(sender, signature), {
        experiment: about?.flag,
        workspace: kind === FEEDBACK_KIND.CONNECTION ? workspace : undefined,
      }),
    }).then(
      (result) => (result.delivered ? undefined : (result.reason ?? FEEDBACK_WORDS.SEND_REFUSAL)),
      () => FEEDBACK_WORDS.SEND_REFUSAL,
    );

    setBusy(false);

    if (refusal !== undefined) {
      setRejection({ words: refusal, input: false });

      return;
    }

    discardDraft(slot);
    onClose();
  };

  const standing = useRef<
    { kind: FeedbackKind; about: FeedbackFeature | undefined; draft: DialogDraft } | undefined
  >(undefined);

  if (kind !== undefined) standing.current = { kind, about, draft };
  const shown = standing.current;

  const sender = senderOf(shown?.draft ?? draft);
  const full = draft.images.length >= FEEDBACK_LIMITS.MAX_IMAGES;

  return shown === undefined ? null : (
    <Dialog
      open={open}
      size={DIALOG_SIZE.WIDE}
      labelledBy={titleId}
      busy={busy}
      refused={rejection !== undefined}
      holding={draftHasWords(draft)}
      initialFocus={field}
      onDismiss={close}
      dropping={fileDrop.over}
      dropTarget={fileDrop.target}
    >
      <div className="feedback-dialog flex min-h-0 flex-col gap-block-gap">
        <div className="flex min-w-0 items-center justify-between gap-control-gap">
          <Text variant={TEXT_VARIANT.DIALOG} as={TEXT_ELEMENT.H2} id={titleId}>
            {dialogTitle(shown.kind, shown.about)}
          </Text>
          {kindChosen(shown.kind, shown.about) ? (
            <ChoiceBar<FeedbackKind>
              label={FEEDBACK_WORDS.KIND}
              items={FEEDBACK_KIND_CHOICES}
              value={shown.kind}
              look={CHOICE_BAR_LOOK.SEGMENTED}
              size={CHOICE_BAR_SIZE.COMPACT}
              disabled={busy}
              onChange={onKind}
            />
          ) : null}
        </div>
        <SenderRow
          sender={sender}
          account={account}
          workspace={shown.kind === FEEDBACK_KIND.CONNECTION ? workspace : undefined}
          emailRefused={emailLeft && senderEmailInvalid(sender)}
          emailField={emailField}
          busy={busy}
          onChange={(next) => {
            if (next.email !== undefined) setEmailLeft(false);
            changeDraft({ editedSender: { ...sender, ...next, accountId } });
          }}
          onEmailLeft={() => setEmailLeft(true)}
          onSend={() => void send()}
        />
        <div className="py-ui-4">
          <Separator />
        </div>
        <ComposerFrame
          look={COMPOSER_LOOK.BARE}
          className="feedback-dialog-composer -mb-ui-12 flex min-w-0 flex-col"
          dropping={fileDrop.over}
        >
          <ComposerBody
            files={
              <AttachedFileChips
                files={shown.draft.images.map(feedbackImageChip)}
                uploading={busy}
                onRemove={(index) =>
                  changeDraft({
                    images: latestDrafts()[KIND_SLOT[shown.kind]].images.filter(
                      (_, at) => at !== index,
                    ),
                  })
                }
              />
            }
          >
            <div className="feedback-dialog-field">
              <TextArea
                ref={field}
                label={FEEDBACK_COPY[shown.kind].field}
                look={TEXT_AREA_LOOK.BARE}
                placeholder={FEEDBACK_COPY[shown.kind].placeholder}
                maxLength={FEEDBACK_LIMITS.MESSAGE_MAX_LENGTH}
                value={shown.draft.message}
                disabled={busy}
                rows={MESSAGE_ROWS}
                grow
                enterKeyHint={enterKeyHint()}
                submitKey={enterSubmitKey()}
                onSubmit={() => void send()}
                onChange={(message) => changeDraft({ message })}
                onPaste={(event) => {
                  const pasted = imageFiles(event.clipboardData.files);

                  if (pasted.length === 0) {
                    noteCutPaste(event.currentTarget, event.clipboardData.getData("text"));

                    return;
                  }

                  event.preventDefault();
                  void attach(pasted);
                }}
              />
            </div>
          </ComposerBody>
          <ComposerFoot
            tools={
              <AttachFilesButton
                label={FEEDBACK_WORDS.ATTACH}
                accept="image/*"
                disabled={busy || full}
                onFiles={(picked) => void attach(imageFiles(picked))}
              />
            }
            counter={{
              length: shown.draft.message.length,
              limit: FEEDBACK_LIMITS.MESSAGE_MAX_LENGTH,
            }}
            send={{
              label: FEEDBACK_WORDS.SEND,
              empty: !draftHasWords(draft),
              onSend: () => void send(),
              busy,
              busyLabel: FEEDBACK_WORDS.SENDING,
            }}
            notes={[composerNote(rejection, cutWords === shown.draft.message)]}
          />
        </ComposerFrame>
      </div>
    </Dialog>
  );
}
