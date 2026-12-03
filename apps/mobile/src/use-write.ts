/**
 * use-write.ts -- the one way a screen sends a write a person pressed for: what went buzzes as the system does, and what did not says why, in the failure notice with a Try again, or in place where the screen holds its words, and, while the phone is offline, as the one offline notice rather than once for each write.
 *
 * Every press that changes something (a status, a pin, a read mark, a
 * reminder, a send, a merge, an answer, a start, a sign-out) goes through
 * `useWrite`, so no screen can leave a refusal silent: a rejection the host
 * drew a sentence for says that sentence (`actRefusalSentence`, the read the
 * panel's act door makes), an answer the act refuses says what the caller
 * reads of it, and any other failure says the panel's one fixed sentence
 * (`ACT_UNREACHED_WORDS`), never its own text, which goes to the log. While
 * the service cannot be reached (`selectLiveMark`), a write that got no
 * answer says the panel's offline hint once for the stretch
 * (`@repo/ui-native`'s `FailureNotices`). A read on open, a follow, or a
 * report nobody pressed for goes quietly and does not come here.
 */

import { signedInAccountId } from "@repo/credentials/snapshot";
import { ACT_UNREACHED_WORDS, offlineRefusedWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import {
  LIVE_MARK,
  LIVE_MARK_WORDS,
  type LiveMark,
  selectLiveMark,
} from "@repo/host/app-state-reads";
import { actRefusalSentence } from "@repo/host/contract";
import {
  BUZZ,
  type Buzz,
  buzz,
  NO_WRITES,
  NOTICE_KIND,
  newestValue,
  takesRowBack,
  useFailureNotices,
  type WritesBook,
  writeSent,
  writeSettled,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Predicate } from "effect";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { appStateQuery } from "./host/app-state-query.js";
import { useHostActs } from "./host/host-provider.js";
import { type InPlace, saidInPlace } from "./refusal-place.js";

/** How a write's caller reads what came back, and where its refusal is said. */
interface WriteSaying<Answer> {
  /** What a refusal in the answer says; none where the answer is the write gone. None given, every answer is the write gone. */
  readonly refused?: ((answer: Answer) => string | undefined) | undefined;
  /** What a write that got no answer, and no sentence of the host's, says in place of the fixed sentence, such as a send's own words for it. */
  readonly unanswered?: string | undefined;
  /**
   * Whether the notice offers Try again, which sends the write again as it
   * was: always, or, for a refusal the answer carried, only where the answer
   * says another attempt could go, as a thread resolved already never can.
   */
  readonly retry?: boolean | ((answer: Answer) => boolean) | undefined;
  /**
   * What the write sets, such as a thread's reminder or a task's status, by
   * which a newer write of the same thing makes an older one's Try again do
   * nothing, so it never puts back an older choice over a newer one; a
   * write that sets several things, such as a relation change that moves a
   * parent between two tasks, names each.
   */
  readonly subject?: WriteSubject | readonly WriteSubject[] | undefined;
  /** The buzz a write that went plays; none for one that goes quietly, such as a read mark. */
  readonly went?: Buzz | undefined;
  /** What runs once the write went, whether on its first send or a Try again, such as the notice that offers its Undo. */
  readonly done?: (() => void) | undefined;
  /**
   * Says the refusal in place, beside what the write came from, rather than
   * in the notice, such as a send whose words go back into its field; it is
   * told the refusal's words, the offline hint among them, and whether the
   * offline notice already said it, and the error buzz still plays. It
   * answers false where nothing holds its words any more, such as a sheet
   * that closed before the refusal came back, and the notice says it instead.
   */
  readonly inPlace?: InPlace | undefined;
}

/** Sends `act`, says what came back, and answers whether it went. Never rejects. */
export type Write = <Answer>(
  act: () => PromiseLike<Answer>,
  saying?: WriteSaying<Answer>,
) => Promise<boolean>;

/** What a write sets, of which a newer write makes an older one's Try again do nothing. */
export const WRITE_SUBJECT = {
  THREAD_READ: "thread-read",
  THREAD_REMINDER: "thread-reminder",
  TASK_STATUS: "task-status",
  TASK_DESCRIPTION: "task-description",
  TASK_PRIORITY: "task-priority",
  TASK_ASSIGNEE: "task-assignee",
  TASK_PIN: "task-pin",
  REPOSITORY_PIN: "repository-pin",
  AGENT_PIN: "agent-pin",
  AGENT_NAME: "agent-name",
  AGENT_DEFAULT_MACHINE: "agent-default-machine",
  /** A Manager's chat's read mark: Mark all as read's read and Mark as unread from a message alike, so a Try again never sends an older mark over a newer one. */
  AGENT_READ: "agent-read",
  TASK_READ: "task-read",
  TASK_NAME: "task-name",
  TASK_REPOSITORY: "task-repository",
  TASK_PARENT: "task-parent",
  TASK_SECTION: "task-section",
  TASK_FOLLOWING: "task-following",
  TASK_COMMENT: "task-comment",
  TASK_WORKSPACE: "task-workspace",
  SANDBOX_SIZE: "sandbox-size",
  AUTOMATION_SWITCH: "automation-switch",
} as const;

type WriteSubjectKind = (typeof WRITE_SUBJECT)[keyof typeof WRITE_SUBJECT];

/** One thing a write sets: its kind, and the thread's, task's, or agent's id. */
interface WriteSubject {
  readonly kind: WriteSubjectKind;
  readonly id: string;
}

/** The newest write of each subject, by kind then id, counted, which a Try again checks it still is. */
const newestWrite = new Map<WriteSubjectKind, Map<string, number>>();

/** The count of `subject`'s newest write, once one more is sent. */
function sentAnew(subject: WriteSubject): number {
  const ofKind = newestWrite.get(subject.kind) ?? new Map<string, number>();
  const sent = (ofKind.get(subject.id) ?? 0) + 1;
  newestWrite.set(subject.kind, ofKind.set(subject.id, sent));

  return sent;
}

/** Whether the write counted `sent` is still `subject`'s newest. */
function stillNewest(subject: WriteSubject, sent: number): boolean {
  return newestWrite.get(subject.kind)?.get(subject.id) === sent;
}

/** The marks that say the service cannot be reached now. */
export const OFFLINE_MARKS: ReadonlySet<LiveMark | undefined> = new Set([
  LIVE_MARK.MAC_OFFLINE,
  LIVE_MARK.SERVICE_OFFLINE,
]);

/**
 * Says the phone is offline once, as a stretch offline begins, as the
 * panel's Offline mark says it, and lets the notice go once the service
 * answers again, so the next stretch is said anew; it is the one place the
 * app says so, since no screen says a read that failed meanwhile
 * (`service-reached.tsx`). It also says how many changes made offline the
 * service refused once they were sent again, as the panel's toast does,
 * each taken back where it was drawn; the count is cleared as it is said,
 * since this phone's host keeps its own. The root mounts it once, over
 * every screen, after `useNoticeForAccount`, whose clear must come first.
 */
export function useOfflineNotice(): void {
  const notices = useFailureNotices();
  const acts = useHostActs();
  const { data: mark } = useQuery({ ...appStateQuery, select: selectLiveMark });

  const { data: refused = 0 } = useQuery({
    ...appStateQuery,
    select: (state) => state.network.offlineRefused ?? 0,
  });

  const { data: accountId } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  // Note that it is said anew for each account, after `useNoticeForAccount` let the last one's notices go, so a launch offline or a sign-in while offline still says it.
  useEffect(() => {
    if (mark !== undefined && OFFLINE_MARKS.has(mark)) {
      notices.say({ kind: NOTICE_KIND.OFFLINE, words: LIVE_MARK_WORDS[mark].hint });
    } else notices.online();
  }, [mark, accountId, notices]);
  useEffect(() => {
    if (refused === 0) return;
    buzz(BUZZ.ERROR);
    notices.say({ kind: NOTICE_KIND.REFUSED, words: offlineRefusedWords(refused) });
    acts[ACT_KIND.TASKS_OFFLINE_REFUSED_CLEAR]().catch((cause: unknown) =>
      console.error("The count of changes refused offline was not cleared.", cause),
    );
  }, [refused, notices, acts]);
}

/**
 * Lets every standing notice go as the signed-in account changes, signed out
 * by Settings, the menu bar, or a refused renewal, or another signed in, so
 * no Try again or Undo a notice offered acts for the next account with the
 * last one's words or pictures.
 */
export function useNoticeForAccount(): void {
  const notices = useFailureNotices();

  const { data: accountId } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  useEffect(() => {
    notices.clear();
  }, [accountId, notices]);
}

/** The write door every press goes through; see the module's head. */
export function useWrite(): Write {
  const notices = useFailureNotices();
  const { data: mark } = useQuery({ ...appStateQuery, select: selectLiveMark });
  // Note that the mark is read as the answer lands, not as the press was made, since a write waits on the service for as long as its call does.
  const markNow = useRef(mark);
  // Note that it is written as the render commits, before any answer that lands after it reads it.
  useLayoutEffect(() => {
    markNow.current = mark;
  }, [mark]);

  const write: Write = useCallback(
    <Answer>(act: () => PromiseLike<Answer>, saying: WriteSaying<Answer> = {}) => {
      const send = (): Promise<boolean> => {
        // Note that the write keeps the column its press landed in as it starts, so its notice stands there however long the service takes, whatever is pressed meanwhile.
        const column = notices.pressedColumn();
        const subjects = saying.subject === undefined ? [] : [saying.subject].flat();
        const sent = subjects.map((subject) => ({ subject, count: sentAnew(subject) }));

        // Note that Try again sends nothing once a newer write of any of its subjects was sent.
        const again = () => {
          if (sent.every(({ subject, count }) => stillNewest(subject, count))) void send();
        };

        const failed = (words: string, unreached: boolean, retry: boolean): false => {
          buzz(BUZZ.ERROR);
          const now = markNow.current;
          const offline = unreached && now !== undefined && OFFLINE_MARKS.has(now);
          const said = offline ? LIVE_MARK_WORDS[now].hint : words;

          if (offline) notices.say({ kind: NOTICE_KIND.OFFLINE, words: said, column });

          if (saidInPlace(saying.inPlace, said, offline)) return false;

          if (!offline) {
            notices.say({
              kind: NOTICE_KIND.REFUSED,
              words,
              retry: retry ? again : undefined,
              column,
            });
          }

          return false;
        };

        let started: PromiseLike<Answer>;

        try {
          started = act();
        } catch (thrown) {
          started = Promise.reject(thrown);
        }

        return Promise.resolve(started).then(
          (answer) => {
            const words = saying.refused?.(answer);

            const retry = Predicate.isFunction(saying.retry)
              ? saying.retry(answer)
              : saying.retry === true;

            if (words !== undefined) return failed(words, false, retry);

            if (saying.went !== undefined) buzz(saying.went);
            saying.done?.();

            return true;
          },
          (cause: unknown) => {
            const sentence = actRefusalSentence(cause);
            const retry = saying.retry !== undefined && saying.retry !== false;

            if (sentence !== undefined) return failed(sentence, false, retry);
            console.error("A write did not go.", cause);

            return failed(saying.unanswered ?? ACT_UNREACHED_WORDS, true, retry);
          },
        );
      };

      return send();
    },
    [notices],
  );

  return write;
}

type Said = { words?: string };

/**
 * Sends `act` through `write` for a press that says its refusal in place
 * with `@repo/ui-native`'s `useAsyncAction`: answers the words to say, the
 * host's own or the offline hint, or none once it went.
 */
export function refusalOf<Answer>(
  write: Write,
  act: () => PromiseLike<Answer>,
): Promise<string | undefined> {
  const said: Said = {};

  return write(act, {
    inPlace: (words) => {
      said.words = words;
    },
  }).then(() => said.words);
}

/** Writes a screen sends one after another, on rows of their own, and the refusals it says for them. */
export interface LatestWrites<Refusal, Value> {
  /** Why each row's newest write was refused, by the row it changes, until that row's next write is sent. */
  readonly refusals: ReadonlyMap<string, Refusal>;
  /** The refusals said, in the order they were said and each once, for a group's one footer. */
  readonly said: readonly Refusal[];
  /**
   * Sends `act` at once for the row `row` names, such as a member's id or a
   * setting's field, even while an earlier one is out, and answers false only
   * where its refusal takes the row back: refused, and still the row's newest
   * write, so the caller redraws the row from what is stored.
   */
  readonly run: (
    row: string,
    value: Value,
    act: () => PromiseLike<Refusal | undefined>,
  ) => Promise<boolean>;
  /** What a new pick on `row` is compared with: the value its newest write carries while out, else `drawn` (`newestValue`). */
  readonly newest: (row: string, drawn: Value) => Value;
}

/**
 * Writes that each go out at once, each row's newest refusal kept to say, for
 * acts the host declares, so their change is drawn as they are sent and a
 * refusal rolls it back. Note that this is `useAsyncAction` without its lock,
 * because a second pick or press while the first is out (an effort right after
 * a model, or one member's role right after another's) is a write of its own,
 * which the lock dropped unseen. Writes to one row follow each other, so an
 * earlier one's refusal landing after a later one began is not said, as an
 * agent's model picks keep only the latest's (`use-agent-model.ts`), and its
 * caller hears it as nothing to take back, since the later pick stands. Writes to two rows are each their own, so
 * a refused one is said whatever another row's write did. A row's pick is
 * compared with `newest`, the value its write still out carries, so a pick
 * back to the drawn value before that write is drawn still goes.
 */
export function useLatestWrites<Refusal, Value = undefined>(
  unanswered: (cause: unknown) => Refusal,
): LatestWrites<Refusal, Value> {
  // Note that the book is held in a ref as well as drawn, because two writes in one frame both read the state the last draw left, and only the ref is written before the second lands.
  const book = useRef<WritesBook<Refusal, Value>>(NO_WRITES);
  const [refusals, setRefusals] = useState<ReadonlyMap<string, Refusal>>(NO_WRITES.refusals);
  const newestUnanswered = useRef(unanswered);
  useEffect(() => {
    newestUnanswered.current = unanswered;
  }, [unanswered]);

  const run = useCallback(
    (row: string, value: Value, act: () => PromiseLike<Refusal | undefined>): Promise<boolean> => {
      const sent = writeSent(book.current, row, value);
      book.current = sent.book;
      setRefusals(sent.book.refusals);

      // Note that it answers false only for a refusal that takes the row back, so a caller redraws a row from what is stored only then, never over a later pick still out.
      const settle = (said: Refusal | undefined): boolean => {
        const back = takesRowBack(book.current, row, sent.write, said);
        book.current = writeSettled(book.current, row, sent.write, said);
        setRefusals(book.current.refusals);

        return !back;
      };

      let started: PromiseLike<Refusal | undefined>;

      try {
        started = act();
      } catch (thrown) {
        // Note that an act that throws before it starts anything is refused as one that rejects is.
        started = Promise.reject(thrown);
      }

      return Promise.resolve(started).then(
        (said) => settle(said ?? undefined),
        (cause: unknown) => settle(newestUnanswered.current(cause)),
      );
    },
    [],
  );

  const newest = useCallback(
    (row: string, drawn: Value): Value => newestValue(book.current, row, drawn),
    [],
  );

  return useMemo(
    // Note that a footer says each refusal once, though two rows' writes were refused in the same words.
    () => ({ refusals, said: [...new Set(refusals.values())], run, newest }),
    [refusals, run, newest],
  );
}
