import { signedInAccountId } from "@repo/credentials/snapshot";
import { FAILURE_KIND, refusedAnswer, writeFailureReport } from "@repo/features/shown-failure";
import { ACT_UNREACHED_WORDS, offlineRefusedWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import {
  LIVE_MARK,
  LIVE_MARK_WORDS,
  type LiveMark,
  selectLiveMark,
} from "@repo/host/app-state-reads";
import { actRefusalFacts, actRefusalSentence } from "@repo/host/contract";
import {
  alertFailure,
  BUZZ,
  type Buzz,
  buzz,
  createOfflineAlertGate,
  NO_WRITES,
  newestValue,
  takesRowBack,
  type WritesBook,
  writeSent,
  writeSettled,
} from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Predicate } from "effect";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { reportShownFailure } from "./crash-reports.js";
import { appStateQuery } from "./host/app-state-query.js";
import { useHostActs } from "./host/host-provider.js";
import { type InPlace, type InPlaceFailure, saidInPlace } from "./refusal-place.js";
import { clearShakeUndo } from "./shake-undo/shake-undo.js";

interface WriteSaying<Answer> {
  readonly refused?: ((answer: Answer) => string | undefined) | undefined;
  readonly unanswered?: string | undefined;
  readonly retry?: boolean | ((answer: Answer) => boolean) | undefined;
  readonly subject?: WriteSubject | readonly WriteSubject[] | undefined;
  readonly went?: Buzz | undefined;
  readonly done?: (() => void) | undefined;
  readonly inPlace?: InPlace<Answer> | undefined;
}

export type Write = <Answer>(
  act: () => PromiseLike<Answer>,
  saying?: WriteSaying<Answer>,
) => Promise<boolean>;

export const WRITE_SUBJECT = {
  THREAD_READ: "thread-read",
  THREAD_REMINDER: "thread-reminder",
  THREAD_DONE: "thread-done",
  TASK_STATUS: "task-status",
  TASK_DESCRIPTION: "task-description",
  TASK_PRIORITY: "task-priority",
  TASK_ASSIGNEE: "task-assignee",
  TASK_PIN: "task-pin",
  AGENT_PIN: "agent-pin",
  AGENT_NAME: "agent-name",
  AGENT_DEFAULT_MACHINE: "agent-default-machine",
  DEFAULT_MACHINE: "default-machine",
  AGENT_READ: "agent-read",
  TASK_READ: "task-read",
  TASK_NAME: "task-name",
  TASK_PARENT: "task-parent",
  TASK_SECTION: "task-section",
  TASK_FOLLOWING: "task-following",
  TASK_COMMENT: "task-comment",
  TASK_WORKSPACE: "task-workspace",
  SANDBOX_SIZE: "sandbox-size",
  AUTOMATION_SWITCH: "automation-switch",
  LATER: "later",
  SETTING: "setting",
} as const;

type WriteSubjectKind = (typeof WRITE_SUBJECT)[keyof typeof WRITE_SUBJECT];

interface WriteSubject {
  readonly kind: WriteSubjectKind;
  readonly id: string;
}

const newestWrite = new Map<WriteSubjectKind, Map<string, number>>();

function sentAnew(subject: WriteSubject): number {
  const ofKind = newestWrite.get(subject.kind) ?? new Map<string, number>();
  const sent = (ofKind.get(subject.id) ?? 0) + 1;
  newestWrite.set(subject.kind, ofKind.set(subject.id, sent));

  return sent;
}

function stillNewest(subject: WriteSubject, sent: number): boolean {
  return newestWrite.get(subject.kind)?.get(subject.id) === sent;
}

export const OFFLINE_MARKS: ReadonlySet<LiveMark | undefined> = new Set([
  LIVE_MARK.MAC_OFFLINE,
  LIVE_MARK.SERVICE_OFFLINE,
]);

const offlineAlert = createOfflineAlertGate();
let sessionGeneration = 0;

export function useOfflineNotice(): void {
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

  useEffect(() => {
    if (mark === undefined || !OFFLINE_MARKS.has(mark)) offlineAlert.reset();
  }, [mark, accountId]);
  useEffect(() => {
    if (refused === 0) return;
    buzz(BUZZ.ERROR);
    alertFailure({ message: offlineRefusedWords(refused) });
    acts[ACT_KIND.TASKS_OFFLINE_REFUSED_CLEAR]().catch((cause: unknown) =>
      console.error("The count of changes refused offline was not cleared.", cause),
    );
  }, [refused, acts]);
}

export function useNoticeForAccount(): void {
  const { data: accountId } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  useEffect(() => {
    sessionGeneration += 1;
    offlineAlert.reset();
    clearShakeUndo();
  }, [accountId]);
}

export function useWrite(): Write {
  const client = useQueryClient();
  const { data: mark } = useQuery({ ...appStateQuery, select: selectLiveMark });
  const markNow = useRef(mark);
  useLayoutEffect(() => {
    markNow.current = mark;
  }, [mark]);

  const write: Write = useCallback(
    <Answer>(act: () => PromiseLike<Answer>, saying: WriteSaying<Answer> = {}) => {
      const send = (): Promise<boolean> => {
        const startedGeneration = sessionGeneration;
        const subjects = saying.subject === undefined ? [] : [saying.subject].flat();
        const sent = subjects.map((subject) => ({ subject, count: sentAnew(subject) }));

        const again = () => {
          if (sessionGeneration !== startedGeneration) return;

          if (sent.every(({ subject, count }) => stillNewest(subject, count))) void send();
        };

        const failed = (words: string, failure: InPlaceFailure<Answer>, retry: boolean): false => {
          if (sessionGeneration !== startedGeneration) return false;
          buzz(BUZZ.ERROR);
          reportShownFailure(
            writeFailureReport(failure, client.getQueryData(appStateQuery.queryKey)),
          );
          const unreached = failure.kind === FAILURE_KIND.UNEXPECTED;
          const now = markNow.current;
          const offline = unreached && now !== undefined && OFFLINE_MARKS.has(now);
          const said = offline ? LIVE_MARK_WORDS[now].hint : words;

          if (offline) {
            if (offlineAlert.shouldAlert()) alertFailure({ message: said });
            saidInPlace(saying.inPlace, said, true, failure);

            return false;
          }

          if (saidInPlace(saying.inPlace, said, false, failure)) return false;

          alertFailure({ message: words, retry: retry ? again : undefined });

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

            if (words !== undefined) {
              return failed(words, { ...refusedAnswer(answer), answer }, retry);
            }

            if (sessionGeneration !== startedGeneration) return false;

            if (saying.went !== undefined) buzz(saying.went);
            saying.done?.();

            return true;
          },
          (cause: unknown) => {
            const sentence = actRefusalSentence(cause);
            const retry = saying.retry !== undefined && saying.retry !== false;

            if (sentence !== undefined) {
              const refusal = {
                cause: actRefusalFacts(cause) ?? cause,
                kind: FAILURE_KIND.REFUSED,
              };

              return failed(sentence, refusal, retry);
            }

            console.error("Failed to write.", cause);
            const unanswered = { cause, kind: FAILURE_KIND.UNEXPECTED };

            return failed(saying.unanswered ?? ACT_UNREACHED_WORDS, unanswered, retry);
          },
        );
      };

      return send();
    },
    [client],
  );

  return write;
}

type Said = { words?: string };

export function refusalOf<Answer>(
  write: Write,
  act: () => PromiseLike<Answer>,
  refused?: (answer: Answer) => string | undefined,
): Promise<string | undefined> {
  const said: Said = {};

  return write(act, {
    refused,
    inPlace: (words) => {
      said.words = words;
    },
  }).then(() => said.words);
}

export interface LatestWrites<Refusal, Value> {
  readonly refusals: ReadonlyMap<string, Refusal>;
  readonly said: readonly Refusal[];
  readonly run: (
    row: string,
    value: Value,
    act: () => PromiseLike<Refusal | undefined>,
  ) => Promise<boolean>;
  readonly newest: (row: string, drawn: Value) => Value;
}

export function useLatestWrites<Refusal, Value = undefined>(
  unanswered: (cause: unknown) => Refusal,
): LatestWrites<Refusal, Value> {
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
    () => ({ refusals, said: [...new Set(refusals.values())], run, newest }),
    [refusals, run, newest],
  );
}
