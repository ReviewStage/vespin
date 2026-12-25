import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import {
  CONNECTION_REQUEST_WORDS,
  draftSubmission,
  FEEDBACK_COPY,
  FEEDBACK_IMAGE_TYPE,
  FEEDBACK_KIND,
  FEEDBACK_KIND_CHOICES,
  FEEDBACK_LIMITS,
  FEEDBACK_WORDS,
  type FeedbackImage,
  type FeedbackKind,
  type FeedbackWorkspace,
  feedbackSignature,
  isFeedbackImageType,
  signatureLine,
} from "@repo/features/feedback";
import { lengthCountShown, lengthCountWords } from "@repo/features/length-count";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccount, selectWorkspaces } from "@repo/host/app-state-reads";
import { type Experiment, isExperiment } from "@repo/settings";
import { feedbackTitle } from "@repo/settings/experimental-page";
import {
  AttachRow,
  BUZZ,
  buzz,
  ConfirmAsk,
  FOOTER_TONE,
  GLYPH,
  glyphSymbol,
  ListSection,
  SCREEN_GROUND,
  ScopePicker,
  Screen,
  SettingsForm,
  ToggleRow,
  useAnnounced,
  useColors,
  WordsField,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams } from "expo-router";
import { Fragment, useEffect, useRef, useState } from "react";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useHostActs } from "../../../host/host-provider.js";
import {
  type AttachedPictures,
  type PictureBounds,
  useAttachedPictures,
} from "../../../use-attached-pictures.js";
import { DISCARD_WORDS, useKeptWords } from "../../../use-kept-words.js";
import { useWrite } from "../../../use-write.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const TEST_IDS = { WORDS: "feedback-words", ATTACH: "feedback-attach" } as const;

const FEEDBACK_PICTURES: PictureBounds = {
  most: FEEDBACK_LIMITS.MAX_IMAGES,
  pictureBytes: FEEDBACK_LIMITS.IMAGE_MAX_BYTES,
  totalBytes: FEEDBACK_LIMITS.MAX_IMAGES * FEEDBACK_LIMITS.IMAGE_MAX_BYTES,
  quality: 0.5,
  full: FEEDBACK_WORDS.FULL,
};

function counted(message: string): string | undefined {
  const length = message.trim().length;
  const limit = FEEDBACK_LIMITS.MESSAGE_MAX_LENGTH;

  return lengthCountShown(length, limit) ? lengthCountWords(length, limit) : undefined;
}

const NO_WORDS: Readonly<Record<FeedbackKind, string>> = {
  [FEEDBACK_KIND.FEEDBACK]: "",
  [FEEDBACK_KIND.PROMPT]: "",
  [FEEDBACK_KIND.CONNECTION]: "",
};

const NO_WORKSPACES: readonly never[] = [];

function screenTitle(asked: FeedbackKind, about: Experiment | undefined): string | undefined {
  if (asked === FEEDBACK_KIND.CONNECTION) return CONNECTION_REQUEST_WORDS.TITLE;

  return about === undefined ? undefined : feedbackTitle(about);
}

function screenshotsOf(pictures: AttachedPictures): readonly FeedbackImage[] {
  return (pictures.files ?? []).map((file) => ({
    name: file.name,
    mediaType: isFeedbackImageType(file.mediaType) ? file.mediaType : FEEDBACK_IMAGE_TYPE.JPEG,
    base64: file.data,
  }));
}

export default function FeedbackScreen() {
  const colors = useColors();

  const { experiment, kind: askedKind } = useLocalSearchParams<{
    experiment?: string;
    kind?: string;
  }>();

  const about = isExperiment(experiment) ? experiment : undefined;

  const asked =
    askedKind === FEEDBACK_KIND.CONNECTION ? FEEDBACK_KIND.CONNECTION : FEEDBACK_KIND.FEEDBACK;

  const pinned = about !== undefined || asked === FEEDBACK_KIND.CONNECTION;
  const title = screenTitle(asked, about);
  const { data: listed } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(listed ?? NO_WORKSPACES);

  const [openedIn, setOpenedIn] = useState<FeedbackWorkspace | undefined>(() =>
    chosen === undefined ? undefined : { id: chosen.id, name: chosen.name },
  );

  if (openedIn === undefined && chosen !== undefined) {
    setOpenedIn({ id: chosen.id, name: chosen.name });
  }

  const requestWorkspace = asked === FEEDBACK_KIND.CONNECTION ? openedIn : undefined;
  const acts = useHostActs();
  const write = useWrite();
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });

  const signature = feedbackSignature(
    account?.status === ACCOUNT_STATUS.SIGNED_IN ? account : undefined,
  );

  const [kind, setKind] = useState<FeedbackKind>(asked);
  const [words, setWords] = useState(NO_WORDS);
  const [signed, setSigned] = useState(true);
  const [note, setNote] = useState<string | undefined>(undefined);
  const [thanked, setThanked] = useState<FeedbackKind | undefined>(undefined);
  useAnnounced(thanked === kind ? FEEDBACK_WORDS.SENT : undefined);
  const [sending, setSending] = useState(false);
  const out = useRef(false);
  const standing = useRef(true);
  useEffect(() => {
    standing.current = true;

    return () => {
      standing.current = false;
    };
  }, []);
  const [sends, setSends] = useState(0);
  const feedbackPictures = useAttachedPictures(setNote, undefined, FEEDBACK_PICTURES);
  const promptPictures = useAttachedPictures(setNote, undefined, FEEDBACK_PICTURES);
  const pictures = kind === FEEDBACK_KIND.FEEDBACK ? feedbackPictures : promptPictures;
  const message = words[kind];

  const drafted =
    Object.values(words).some((each) => each.trim() !== "") ||
    feedbackPictures.files !== undefined ||
    promptPictures.files !== undefined ||
    feedbackPictures.reading ||
    promptPictures.reading;

  const kept = useKeptWords(drafted);

  const held = useRef({
    words,
    feedback: feedbackPictures.attached,
    prompt: promptPictures.attached,
    reading: feedbackPictures.reading || promptPictures.reading,
  });

  useEffect(() => {
    held.current = {
      words,
      feedback: feedbackPictures.attached,
      prompt: promptPictures.attached,
      reading: feedbackPictures.reading || promptPictures.reading,
    };
  });

  const send = () => {
    if (out.current || pictures.reading || message.trim() === "") return;

    if (message.trim().length > FEEDBACK_LIMITS.MESSAGE_MAX_LENGTH) {
      setNote(FEEDBACK_WORDS.TOO_LONG);
      buzz(BUZZ.ERROR);

      return;
    }

    if (pictures.refusal !== undefined) {
      setNote(pictures.refusal);
      buzz(BUZZ.ERROR);

      return;
    }

    const draft = { message, images: screenshotsOf(pictures), signed };
    const sent = new Set(pictures.attached.map((picture) => picture.id));
    const detach = pictures.detach;
    out.current = true;
    setSending(true);
    setNote(undefined);

    void write(
      () =>
        acts[ACT_KIND.FEEDBACK_SEND]({
          submission: draftSubmission(kind, draft, signature, {
            experiment: about,
            workspace: requestWorkspace,
          }),
        }),
      {
        refused: (result) =>
          result.delivered ? undefined : (result.reason ?? FEEDBACK_WORDS.SEND_REFUSAL),
        unanswered: FEEDBACK_WORDS.SEND_REFUSAL,
        inPlace: setNote,
        went: BUZZ.SUCCESS,
      },
    ).then((went) => {
      out.current = false;
      setSending(false);

      if (!went) return;
      const edited = held.current.words[kind] !== message;

      for (const id of sent) detach(id);

      if (!edited) {
        setThanked(kind);
        setWords((current) => ({ ...current, [kind]: "" }));

        if (standing.current) setSends((count) => count + 1);
      }
    });
  };

  const scopes = FEEDBACK_KIND_CHOICES.map((choice) => ({
    label: choice.label,
    selected: choice.value === kind,
    onPress: () => {
      setKind(choice.value);
      setNote(undefined);
      setThanked(undefined);
    },
  }));

  const form = (
    <SettingsForm>
      <ListSection
        footer={note ?? (thanked === kind ? FEEDBACK_WORDS.SENT : counted(message))}
        footerTone={note === undefined ? FOOTER_TONE.NOTE : FOOTER_TONE.FAILURE}
      >
        <Fragment key={sends}>
          <WordsField
            key={kind}
            placeholder={FEEDBACK_COPY[kind].placeholder}
            label={FEEDBACK_COPY[kind].field}
            initialWords={message}
            onWords={(typed) => {
              held.current = {
                ...held.current,
                words: { ...held.current.words, [kind]: typed },
              };
              setWords((current) => ({ ...current, [kind]: typed }));
              setNote(undefined);
              setThanked(undefined);
            }}
            autoFocus
            testId={TEST_IDS.WORDS}
          />
        </Fragment>
        <AttachRow
          pictures={pictures.attached}
          onAdd={pictures.attach.library}
          onDetach={pictures.detach}
          onDropPictures={pictures.drop}
          testId={TEST_IDS.ATTACH}
        />
      </ListSection>
      {signature === undefined ? null : (
        <ListSection footer={signatureLine(signature, signed, requestWorkspace)}>
          <ToggleRow label={FEEDBACK_WORDS.SIGN} on={signed} onChange={setSigned} />
        </ListSection>
      )}
    </SettingsForm>
  );

  return (
    <>
      {title === undefined ? null : <Stack.Screen options={{ title }} />}
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.SEND)}
          variant="prominent"
          tintColor={colors.ACCENT}
          accessibilityLabel={sending ? FEEDBACK_WORDS.SENDING : FEEDBACK_WORDS.SEND}
          disabled={sending || pictures.reading || message.trim() === ""}
          onPress={send}
        >
          {sending ? FEEDBACK_WORDS.SENDING : FEEDBACK_WORDS.SEND}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <ConfirmAsk
        title={DISCARD_WORDS.QUESTION}
        act={DISCARD_WORDS.DISCARD}
        destructive
        presented={kept.asking}
        onAct={() => {
          standing.current = false;
          kept.discard();
        }}
        onDismiss={kept.stay}
      />
      <Screen ground={SCREEN_GROUND.GROUPED}>
        {pinned ? (
          form
        ) : (
          <ScopePicker label={FEEDBACK_WORDS.KIND} scopes={scopes}>
            {form}
          </ScopePicker>
        )}
      </Screen>
    </>
  );
}
