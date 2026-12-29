import { ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import { sizeLabel, UPLOADING_WORDS } from "@repo/features/attachment-model";
import {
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
  type FeedbackSignature,
  type FeedbackWorkspace,
  FRESH_FEEDBACK_DRAFT,
  feedbackSignature,
  signatureLine,
} from "@repo/features/feedback";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { pasteCutWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { feedbackTitle } from "@repo/settings/experimental-page";
import {
  ALIGN,
  ATTACHMENT_STATE,
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
  CHOICE_BAR_LOOK,
  Checkbox,
  ChoiceBar,
  ComposerBody,
  ComposerFoot,
  ComposerFrame,
  type ComposerNote,
  DIALOG_SIZE,
  Dialog,
  DROP_LEAVE,
  DROP_PAYLOAD,
  GAP,
  Inline,
  LAYOUT_ELEMENT,
  TEXT_AREA_LOOK,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextArea,
  Tooltip,
  UPLOAD_COVER_SIZE,
  UPLOAD_COVER_STATE,
  UploadCover,
  useDropTarget,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { UNREPORTED } from "@repo/ui/reported-failure";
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

type FeedbackDrafts = Readonly<Record<DraftSlot, FeedbackDraft>>;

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

function feedbackImageUrl(image: FeedbackImage): string {
  return `data:${image.mediaType};base64,${image.base64}`;
}

function FeedbackImages({
  images,
  busy,
  onRemove,
}: {
  images: readonly FeedbackImage[];
  busy: boolean;
  onRemove: (image: FeedbackImage) => void;
}): React.JSX.Element | null {
  const [ids] = useState(() => new WeakMap<FeedbackImage, string>());
  const minted = useRef(0);

  const idOf = (image: FeedbackImage): string => {
    const known = ids.get(image);

    if (known !== undefined) return known;
    minted.current += 1;
    const id = String(minted.current);
    ids.set(image, id);

    return id;
  };

  if (images.length === 0) return null;

  return (
    <Inline
      as={LAYOUT_ELEMENT.UL}
      gap={GAP.CONTROL}
      align={ALIGN.STRETCH}
      className="feedback-dialog-images"
      aria-label="Screenshots"
    >
      {images.map((image) => (
        <Tooltip key={idOf(image)} label={image.name}>
          <Attachment
            render={<li />}
            state={busy ? ATTACHMENT_STATE.UPLOADING : ATTACHMENT_STATE.DONE}
          >
            <AttachmentMedia variant="image">
              <img src={feedbackImageUrl(image)} alt="" />
              {busy ? (
                <UploadCover size={UPLOAD_COVER_SIZE.CHIP} state={UPLOAD_COVER_STATE.UPLOADING} />
              ) : null}
            </AttachmentMedia>
            <AttachmentContent>
              <AttachmentTitle>
                <ReplayPrivate>{image.name}</ReplayPrivate>
              </AttachmentTitle>
              <AttachmentDescription>
                {busy ? UPLOADING_WORDS : sizeLabel(image.base64)}
              </AttachmentDescription>
            </AttachmentContent>
            <AttachmentActions>
              <AttachmentAction
                aria-label={`Remove ${image.name}`}
                disabled={busy}
                onClick={() => onRemove(image)}
              >
                <GLYPH.CLOSE />
              </AttachmentAction>
            </AttachmentActions>
          </Attachment>
        </Tooltip>
      ))}
    </Inline>
  );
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
  const signatureId = useId();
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

  const writeDraft = (of: DraftSlot, next: FeedbackDraft) => {
    setDrafts({ ...latestDrafts(), [of]: next });
  };

  const discardDraft = (of: DraftSlot) => {
    discards.current[of] += 1;
    writeDraft(of, FRESH_FEEDBACK_DRAFT);
  };

  const changeDraft = (next: Partial<FeedbackDraft>) => {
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
    setBusy(true);
    setRejection(undefined);

    const refusal = await sendFeedback({
      submission: draftSubmission(kind, current, signature, {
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
    { kind: FeedbackKind; about: FeedbackFeature | undefined; draft: FeedbackDraft } | undefined
  >(undefined);

  if (kind !== undefined) standing.current = { kind, about, draft };
  const shown = standing.current;

  const full = draft.images.length >= FEEDBACK_LIMITS.MAX_IMAGES;

  return shown === undefined ? null : (
    <Dialog
      open={open}
      size={DIALOG_SIZE.WIDE}
      title={dialogTitle(shown.kind, shown.about)}
      busy={busy}
      refused={rejection !== undefined}
      holding={draftHasWords(draft)}
      initialFocus={field}
      onDismiss={close}
      dropping={fileDrop.over}
      dropTarget={fileDrop.target}
    >
      <div className="feedback-dialog flex min-h-0 flex-col gap-block-gap">
        {kindChosen(shown.kind, shown.about) ? (
          <ChoiceBar<FeedbackKind>
            label={FEEDBACK_WORDS.KIND}
            items={FEEDBACK_KIND_CHOICES}
            value={shown.kind}
            look={CHOICE_BAR_LOOK.SEGMENTED}
            disabled={busy}
            onChange={onKind}
          />
        ) : null}
        <ComposerFrame
          className="feedback-dialog-composer flex min-w-0 flex-col"
          dropping={fileDrop.over}
        >
          <ComposerBody
            files={
              <FeedbackImages
                images={shown.draft.images}
                busy={busy}
                onRemove={(image) =>
                  changeDraft({
                    images: latestDrafts()[KIND_SLOT[shown.kind]].images.filter(
                      (held) => held !== image,
                    ),
                  })
                }
              />
            }
          >
            <div className="feedback-dialog-field px-ui-12 pt-ui-12">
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
        {signature ? (
          <Checkbox
            checked={shown.draft.signed}
            disabled={busy}
            aria-describedby={signatureId}
            onChange={(signed) => changeDraft({ signed })}
            detail={
              <Text
                as={TEXT_ELEMENT.SPAN}
                variant={TEXT_VARIANT.CAPTION}
                tone={TEXT_TONE.MUTED}
                truncate
                id={signatureId}
              >
                {signatureLine(
                  signature,
                  shown.draft.signed,
                  shown.kind === FEEDBACK_KIND.CONNECTION ? workspace : undefined,
                )}
              </Text>
            }
          >
            {FEEDBACK_WORDS.SIGN}
          </Checkbox>
        ) : null}
      </div>
    </Dialog>
  );
}
