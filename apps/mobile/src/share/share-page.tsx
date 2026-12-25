import { type ShareChat, type ShareThread, shareThreadTitle } from "@repo/features/ios-share-chats";
import {
  SHARE_PAGE_WORDS,
  type ShareOpenThread,
  type SharePicked,
  sharePickedOf,
  shareSections,
} from "@repo/features/ios-share-page-model";
import {
  SHARE_DESTINATION_KIND,
  type ShareDestination,
  type ShareDestinations,
} from "@repo/features/ios-share-wire";
import type { ManagerChatReactionPress } from "@repo/features/manager-chat-live";
import { CHAT_THREAD_WORDS } from "@repo/features/manager-chat-view";
import { SIDEBAR_AGENT_HEAD } from "@repo/features/sidebar-agents-model";
import {
  AskNote,
  COMPOSER_LOOK,
  Composer,
  type ComposerPills,
  EmptyState,
  GLYPH,
  GlassDock,
  KIND_BADGE,
  LEAD_COLUMN,
  LIST_LOOK,
  ListSection,
  RecipientField,
  RowList,
  Screen,
  TaskRow,
  useColors,
} from "@repo/ui-native/share-sheet";
import { type ComponentType, useCallback, useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { PictureOf } from "../member-pictures.js";
import { ShareChatPane, ShareThreadPane } from "./share-chat.js";

const SHARE_PAGE_TEST_ID = {
  FIELD: "share-field",
  ADD: "share-add",
  TO: "share-to",
} as const;

const KIND_HEAD = {
  [SHARE_DESTINATION_KIND.MANAGER]: { title: SIDEBAR_AGENT_HEAD.MANAGERS, glyph: GLYPH.MANAGER },
  [SHARE_DESTINATION_KIND.AGENT]: { title: SIDEBAR_AGENT_HEAD.OTHER_AGENTS, glyph: GLYPH.AGENT },
} as const;

type Recipient = Exclude<ShareDestination, { readonly kind: typeof SHARE_DESTINATION_KIND.THREAD }>;

const styles = StyleSheet.create({ page: { flex: 1 } });

const NO_ROWS: readonly ShareDestination[] = [];

const NO_CHATS: ReadonlyMap<string, ShareChat> = new Map();

const NO_PRESSES: readonly ManagerChatReactionPress[] = [];

const NO_HELD: ReadonlyMap<string, readonly ManagerChatReactionPress[]> = new Map();

function isRecipient(row: ShareDestination): row is Recipient {
  return row.kind !== SHARE_DESTINATION_KIND.THREAD;
}

function RecipientRow({ row }: { readonly row: Recipient }) {
  return (
    <TaskRow
      id={row.id}
      name={row.name}
      agent={
        row.kind === SHARE_DESTINATION_KIND.MANAGER
          ? { kind: KIND_BADGE.MANAGER, badged: false, face: row.face, working: false }
          : { kind: KIND_BADGE.AGENT, badged: false, harness: row.harness, working: false }
      }
      at={row.at}
    />
  );
}

export interface SharePageBarProps {
  readonly title: string;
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
  const opensToRecipient = (props.initialPicks ?? []).length > 0;

  const pick = (id: string | undefined) => {
    if (props.held === true) return false;
    setChosen({ id });
    setOpen(undefined);
    setTyped("");

    if (id !== undefined) pills.field.current?.focus();

    return true;
  };

  const rows = useMemo(() => (destinations?.rows ?? NO_ROWS).filter(isRecipient), [destinations]);
  const chief = destinations?.chief;
  const all = useMemo(() => (chief === undefined ? rows : [chief, ...rows]), [chief, rows]);
  const kinds = useMemo(() => shareSections(rows, typed).kinds, [rows, typed]);

  const chiefFound =
    chief !== undefined && shareSections([chief], typed).kinds.length > 0 ? chief : undefined;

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
    <Screen>
      <RowList
        look={LIST_LOOK.PLAIN}
        headersPin
        picking={{ picked: [], onPick: pick }}
        searched={typed}
        empty={
          chiefFound === undefined && kinds.length === 0 ? (
            <EmptyState title={SHARE_PAGE_WORDS.NO_MATCH} symbol={GLYPH.SEARCH} />
          ) : undefined
        }
      >
        {chiefFound === undefined ? null : (
          <ListSection leadColumn={LEAD_COLUMN.ROW}>
            <RecipientRow row={chiefFound} />
          </ListSection>
        )}
        {kinds.map((section) =>
          section.kind === SHARE_DESTINATION_KIND.THREAD ? null : (
            <ListSection
              key={section.kind}
              title={KIND_HEAD[section.kind].title}
              glyph={KIND_HEAD[section.kind].glyph}
              leadColumn={LEAD_COLUMN.ROW}
            >
              {section.rows.filter(isRecipient).map((row) => (
                <RecipientRow key={row.id} row={row} />
              ))}
            </ListSection>
          ),
        )}
      </RowList>
    </Screen>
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

  return (
    <>
      <Bar
        title={
          thread === undefined ? SHARE_PAGE_WORDS.TITLE : shareThreadTitle(chat, thread, threadRead)
        }
        onBack={thread === undefined ? undefined : closeThread}
        onCancel={onCancel}
      />
      <GlassDock
        bar={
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
            autoFocus={!props.opening && opensToRecipient}
            onSend={
              sending
                ? undefined
                : (sent) => (picked === undefined ? false : onSend(picked.id, sent, thread))
            }
            testIds={{ field: SHARE_PAGE_TEST_ID.FIELD, add: SHARE_PAGE_TEST_ID.ADD }}
          />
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
            barRoom={props.barRoom}
            onRoom={setToRoom}
            testId={SHARE_PAGE_TEST_ID.TO}
          />
        </View>
      </GlassDock>
    </>
  );
}
