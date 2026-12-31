import { type ShareChat, type ShareThread, shareThreadTitle } from "@repo/features/ios-share-chats";
import {
  matchingShareRecipients,
  SHARE_PAGE_WORDS,
  type ShareOpenThread,
  type SharePicked,
  sharePickedOf,
  shareRecipients,
} from "@repo/features/ios-share-page-model";
import { SHARE_DESTINATION_KIND, type ShareDestinations } from "@repo/features/ios-share-wire";
import type { ManagerChatReactionPress } from "@repo/features/manager-chat-live";
import { CHAT_THREAD_WORDS } from "@repo/features/manager-chat-view";
import {
  AskNote,
  COMPOSER_LOOK,
  Composer,
  type ComposerPills,
  EmptyState,
  FabricListSection,
  FabricRowForEach,
  FabricRowList,
  GLYPH,
  GlassDock,
  LIST_LOOK,
  RecipientField,
  RecipientRow,
  useColors,
  useShortWindow,
} from "@repo/ui-native/share-sheet";
import { type ComponentType, useCallback, useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { PictureOf } from "../member-pictures.js";
import { ShareChatPane, ShareThreadPane } from "./share-chat.js";

const SHARE_PAGE_TEST_ID = {
  FIELD: "share-field",
  ADD: "share-add",
  TO: "share-to",
  CLOSE: "share-close",
  BACK: "share-back",
} as const;

const styles = StyleSheet.create({ page: { flex: 1 } });

const NO_CHATS: ReadonlyMap<string, ShareChat> = new Map();

const NO_PRESSES: readonly ManagerChatReactionPress[] = [];

const NO_HELD: ReadonlyMap<string, readonly ManagerChatReactionPress[]> = new Map();

export interface SharePageBarProps {
  readonly title: string;
  readonly hidden: boolean;
  readonly onBack: (() => void) | undefined;
  readonly onCancel: () => void;
}

export interface SharePageProps {
  readonly Bar: ComponentType<SharePageBarProps>;
  readonly destinations: ShareDestinations | undefined;
  readonly chats?: ReadonlyMap<string, ShareChat> | undefined;
  readonly failedChats?: ReadonlySet<string> | undefined;
  readonly threadOf: (to: string, root: string) => ShareThread | undefined;
  readonly onRetryThread: (thread: ShareOpenThread) => void;
  readonly onPicked: (picked: SharePicked | undefined) => void;
  readonly readerId?: string | undefined;
  readonly pictureOf: PictureOf;
  readonly barRoom?: number | undefined;
  readonly words: string;
  readonly onWords: (words: string) => void;
  readonly pills: ComposerPills;
  readonly holdsPictures: boolean;
  readonly opening: boolean;
  readonly initialPicks?: readonly string[] | undefined;
  readonly initialThread?: ShareOpenThread | undefined;
  readonly held?: boolean | undefined;
  readonly sending?: boolean | undefined;
  readonly note?: string | undefined;
  readonly onSend: (to: string, words: string, thread: string | undefined) => boolean;
  readonly onReact?:
    | ((to: string, press: ManagerChatReactionPress) => Promise<boolean>)
    | undefined;
  readonly onCancel: () => void;
}

export function SharePage(props: SharePageProps) {
  const { Bar, destinations, words, onWords, pills, holdsPictures, note, onSend, onCancel } = props;
  const [typed, setTyped] = useState("");
  const [chosen, setChosen] = useState<{ readonly id: string | undefined }>();
  const [open, setOpen] = useState(props.initialThread);
  const closeThread = useCallback(() => setOpen(undefined), []);
  const [held, setHeld] = useState(NO_HELD);
  const [toRoom, setToRoom] = useState(0);
  const colors = useColors();
  const short = useShortWindow();
  const opensToRecipient = (props.initialPicks ?? []).length > 0;
  const addressed = chosen === undefined ? opensToRecipient : chosen.id !== undefined;

  const pick = (id: string | undefined) => {
    if (props.held === true) return false;
    setChosen({ id });
    setOpen(undefined);
    setTyped("");

    return true;
  };

  const all = useMemo(() => shareRecipients(destinations), [destinations]);
  const found = useMemo(() => matchingShareRecipients(all, typed), [all, typed]);

  const pickedId =
    chosen === undefined
      ? props.initialPicks?.find((id) => all.some((each) => each.id === id))
      : chosen.id;

  const picked = all.find((each) => each.id === pickedId);
  const sending = props.sending === true;
  const sendHeld = picked === undefined || (props.held === true && !sending);
  const chat = picked === undefined ? undefined : (props.chats ?? NO_CHATS).get(picked.id);
  const { failedChats, onPicked, onReact } = props;

  const readsChat =
    picked !== undefined &&
    chat === undefined &&
    failedChats !== undefined &&
    !failedChats.has(picked.id);

  const shownId = picked?.id;
  const shownKind = picked?.kind;

  const shown = useMemo(
    () =>
      sharePickedOf(
        shownId === undefined || shownKind === undefined
          ? undefined
          : { id: shownId, kind: shownKind },
        open,
      ),
    [shownId, shownKind, open],
  );

  const thread = shown?.thread;

  const threadRead =
    picked === undefined || thread === undefined ? undefined : props.threadOf(picked.id, thread);

  useEffect(() => onPicked(shown), [onPicked, shown]);

  const heldFor = (
    to: string,
    change: (presses: readonly ManagerChatReactionPress[]) => readonly ManagerChatReactionPress[],
  ) => setHeld((was) => new Map(was).set(to, change(was.get(to) ?? NO_PRESSES)));

  const react =
    picked === undefined || onReact === undefined
      ? undefined
      : (press: ManagerChatReactionPress) => {
          heldFor(picked.id, (presses) => [...presses, press]);
          void onReact(picked.id, press).then((went) => {
            if (!went) heldFor(picked.id, (presses) => presses.filter((each) => each !== press));
          });
        };

  const listing = typed.trim() !== "";

  const pane = {
    chat,
    manager:
      picked?.kind === SHARE_DESTINATION_KIND.MANAGER
        ? { name: picked.name, face: picked.face }
        : undefined,
    readerId: props.readerId,
    pictureOf: props.pictureOf,
    presses: (picked === undefined ? undefined : held.get(picked.id)) ?? NO_PRESSES,
    onReact: react,
    bar: toRoom,
  };

  const body = listing ? (
    <FabricRowList
      look={LIST_LOOK.PLAIN}
      onSelect={pick}
      searched={typed}
      empty={
        found.length === 0 ? (
          <EmptyState title={SHARE_PAGE_WORDS.NO_MATCH} symbol={GLYPH.SEARCH} />
        ) : undefined
      }
    >
      <FabricListSection>
        <FabricRowForEach data={found} keyOf={(row) => row.id}>
          {(row) => (
            <RecipientRow
              {...row}
              detail={
                row.kind === SHARE_DESTINATION_KIND.AGENT && row.task !== row.name
                  ? row.task
                  : undefined
              }
            />
          )}
        </FabricRowForEach>
      </FabricListSection>
    </FabricRowList>
  ) : picked === undefined ? null : thread === undefined ? (
    <ShareChatPane
      key={picked.id}
      {...pane}
      reading={readsChat}
      onOpenThread={(root) => {
        if (props.held !== true) setOpen({ to: picked.id, root });
      }}
    />
  ) : (
    <ShareThreadPane
      {...pane}
      root={thread}
      thread={threadRead}
      onRetry={() => props.onRetryThread({ to: picked.id, root: thread })}
    />
  );

  const onBack = thread === undefined ? undefined : closeThread;

  const acts =
    onBack === undefined
      ? {
          close: {
            label: SHARE_PAGE_WORDS.CANCEL,
            symbol: GLYPH.CLOSE,
            onPress: onCancel,
            testId: SHARE_PAGE_TEST_ID.CLOSE,
          },
        }
      : {
          back: {
            label: SHARE_PAGE_WORDS.BACK,
            symbol: GLYPH.BACK,
            onPress: onBack,
            testId: SHARE_PAGE_TEST_ID.BACK,
          },
        };

  return (
    <>
      <Bar
        hidden={short}
        title={
          thread === undefined ? SHARE_PAGE_WORDS.TITLE : shareThreadTitle(chat, thread, threadRead)
        }
        onBack={onBack}
        onCancel={onCancel}
      />
      <GlassDock
        bar={
          listing ? null : (
            <Composer
              look={COMPOSER_LOOK.BOX}
              placeholder={
                thread === undefined ? SHARE_PAGE_WORDS.PLACEHOLDER : CHAT_THREAD_WORDS.BOX
              }
              words={words}
              onWords={onWords}
              pills={pills}
              head={note === undefined ? undefined : <AskNote words={note} />}
              sendable={!sendHeld && holdsPictures}
              sendHeld={sendHeld}
              editable={props.held !== true}
              autoFocus={!props.opening && addressed}
              onSend={
                sending
                  ? undefined
                  : (sent) => (picked === undefined ? false : onSend(picked.id, sent, thread))
              }
              testIds={{ field: SHARE_PAGE_TEST_ID.FIELD, add: SHARE_PAGE_TEST_ID.ADD }}
            />
          )
        }
      >
        <View style={[styles.page, { backgroundColor: colors.GROUND }]}>
          <View style={[styles.page, { paddingTop: listing ? toRoom : 0 }]}>{body}</View>
          <RecipientField
            lead={SHARE_PAGE_WORDS.TO_LEAD}
            picked={
              picked === undefined
                ? undefined
                : picked.kind === SHARE_DESTINATION_KIND.MANAGER
                  ? { name: picked.name, face: picked.face }
                  : { name: picked.name, harness: picked.harness }
            }
            typed={typed}
            onTyped={setTyped}
            onUnpick={() => pick(undefined)}
            autoFocus={!props.opening && !opensToRecipient}
            barRoom={short ? undefined : props.barRoom}
            acts={short ? acts : undefined}
            onRoom={setToRoom}
            testId={SHARE_PAGE_TEST_ID.TO}
          />
        </View>
      </GlassDock>
    </>
  );
}
