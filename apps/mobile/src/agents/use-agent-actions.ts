import {
  ARCHIVE_FAILED,
  ARCHIVE_NOT_READY,
  DELETE_FAILED,
  PIN_FAILED,
  RENAME_FAILED,
  STOP_FAILED,
  STOP_NOTHING_YET,
  UNARCHIVE_FAILED,
} from "@repo/features/agent-refusal-words";
import { agentAtWork } from "@repo/features/agent-status";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  MANAGER_FACE_FAILED,
  type ManagerFace,
  sameManagerFace,
} from "@repo/features/manager-face";
import {
  archiveStopWords,
  deleteAgentWords,
  type StopAgentsWords,
} from "@repo/features/tasks-model";
import { ACT_KIND } from "@repo/host/acts";
import { BUZZ, buzz } from "@repo/ui-native";
import { useQueryClient } from "@tanstack/react-query";
import { setStringAsync } from "expo-clipboard";
import { useFocusEffect } from "expo-router/react-navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { heldNote } from "../refusal-place.js";
import { useAgentRow, useTaskListMarks } from "../tasks/task-windows.js";
import { useWrite } from "../use-write.js";
import { sendAgentPin, useAgentPinned } from "./agent-pins-drawn.js";
import { AGENT_INSTRUCTIONS_QUERY, useReadAgent } from "./use-agent.js";
import { useTasksOpened } from "./use-tasks-opened.js";

const ACT_FAILED = {
  RENAME: RENAME_FAILED,
  ARCHIVE: ARCHIVE_FAILED,
  COPY: "The link could not be copied.",
  INSTRUCTIONS: "The instructions were not saved.",
} as const;

const ARCHIVE_AT_REST = { title: archiveStopWords(false).title, act: "Archive agent" } as const;

interface ArchiveQuestion {
  readonly title: string;
  readonly message: string | undefined;
  readonly act: string;
}

function archiveQuestion(working: boolean): ArchiveQuestion {
  const stopWords = archiveStopWords(false);

  return working
    ? { title: stopWords.title, message: stopWords.body, act: stopWords.verb }
    : { title: ARCHIVE_AT_REST.title, message: undefined, act: ARCHIVE_AT_REST.act };
}

export interface ArchiveAsk {
  readonly question: ArchiveQuestion;
  readonly ask: (agentId: string) => Promise<boolean>;
  readonly answered: (archive: () => void, present: () => void) => void;
}

export function useArchiveAsk(agentId: string): ArchiveAsk {
  const readAgent = useReadAgent();
  const marks = useTaskListMarks();
  const [askedWorking, setAskedWorking] = useState(false);
  const latest = useRef(0);

  const heldWorks = (asked: string): boolean | undefined => {
    const held = marks.agent(asked);

    return held === undefined ? undefined : agentAtWork(held.status);
  };

  useFocusEffect(
    useCallback(
      () => () => {
        latest.current += 1;
      },
      [],
    ),
  );

  const works = (asked: string): Promise<boolean> =>
    readAgent(asked).then((fresh) => fresh === undefined || agentAtWork(fresh.status));

  const read = (asked: string): Promise<boolean | undefined> => {
    latest.current += 1;
    const mine = latest.current;

    return works(asked).then((working) => {
      if (latest.current !== mine) return undefined;
      setAskedWorking(working);

      return working;
    });
  };

  return {
    question: archiveQuestion(askedWorking),
    ask: (asked) => {
      const held = heldWorks(asked);

      if (held === undefined) return read(asked).then((working) => working !== undefined);
      latest.current += 1;
      setAskedWorking(held);

      return Promise.resolve(true);
    },
    answered: (archive, present) => {
      if (askedWorking) {
        archive();

        return;
      }

      const held = heldWorks(agentId);

      if (held === false) {
        archive();

        return;
      }

      if (held === true) {
        setAskedWorking(true);
        present();

        return;
      }

      const pressed = latest.current;

      void works(agentId).then((working) => {
        if (!working) {
          archive();

          return;
        }

        if (latest.current !== pressed) return;
        setAskedWorking(true);
        present();
      });
    },
  };
}

export interface AgentActions {
  readonly title: string;
  readonly pinned: boolean;
  readonly copyLink: () => void;
  readonly rename: (title: string) => void;
  readonly changeFace: (face: ManagerFace) => void;
  readonly changeInstructions: (instructions: string) => void;
  readonly pin: () => void;
  readonly stop: () => void;
  readonly stopping: boolean;
  readonly archiveAsk: ArchiveAsk;
  readonly archive: (onArchived: () => void) => void;
  readonly unarchive: () => Promise<boolean>;
  readonly broughtBack: boolean;
  readonly deleteQuestion: (name: string) => Promise<StopAgentsWords>;
  readonly remove: (onDeleted: () => void) => void;
  readonly note: string | undefined;
  readonly clearNote: () => void;
  readonly leaving: () => void;
}

export function useAgentActions(agentId: string, address: string | undefined): AgentActions {
  const acts = useHostActs();
  const tasksOpened = useTasksOpened();
  const write = useWrite();
  const queryClient = useQueryClient();
  const agent = useAgentRow(agentId);
  const pinned = useAgentPinned(agentId);
  const [note, setNote] = useState<string | undefined>(undefined);
  const [stopping, setStopping] = useState(false);
  const [broughtBack, setBroughtBack] = useState(false);
  const unarchiving = useRef<Promise<boolean> | undefined>(undefined);
  const listedBack = agent !== undefined && agent.archivedAt === undefined;
  const writing = agent !== undefined && agentAtWork(agent.status);

  useEffect(() => {
    if (!writing) setStopping(false);
  }, [writing]);

  useEffect(() => {
    if (broughtBack && listedBack) setBroughtBack(false);
  }, [broughtBack, listedBack]);
  const archiveAsk = useArchiveAsk(agentId);
  const [heldOwnNote] = useState(() => heldNote(setNote));
  useEffect(() => {
    heldOwnNote.hold();

    return heldOwnNote.letGo;
  }, [heldOwnNote]);
  const { inPlace } = heldOwnNote;

  const send = (
    sent: () => Promise<{ readonly failure: string } | object>,
    failed: string,
    onTaken?: () => void,
    refusedAs: (failure: string) => string = () => failed,
  ) => {
    setNote(undefined);
    write(sent, {
      refused: (answer) => ("failure" in answer ? refusedAs(answer.failure) : undefined),
      unanswered: failed,
      inPlace,
      went: BUZZ.SUCCESS,
    }).then((went) => {
      if (went) onTaken?.();
    });
  };

  return {
    title: agent?.title ?? "",
    pinned,
    copyLink: () => {
      setNote(undefined);

      if (address === undefined) return;
      setStringAsync(address)
        .then(() => buzz(BUZZ.LIGHT))
        .catch((cause: unknown) => {
          console.error(ACT_FAILED.COPY, cause);
          setNote(ACT_FAILED.COPY);
        });
    },
    rename: (title) => {
      if (title === "" || title === agent?.title) return;
      send(() => acts[ACT_KIND.AGENTS_RENAME]({ agentId, title }), ACT_FAILED.RENAME);
    },
    changeFace: (face) => {
      if (sameManagerFace(agent?.face, face)) return;
      send(() => acts[ACT_KIND.AGENTS_FACE]({ agentId, face }), MANAGER_FACE_FAILED);
    },
    changeInstructions: (instructions) =>
      send(
        () => acts[ACT_KIND.AGENTS_MANAGER_CHANGE]({ agentId, instructions }),
        ACT_FAILED.INSTRUCTIONS,
        () => void queryClient.invalidateQueries({ queryKey: [AGENT_INSTRUCTIONS_QUERY] }),
      ),
    pin: () =>
      send(
        () => sendAgentPin(acts, agentId, agent?.taskId ?? null, !pinned),
        pinned ? PIN_FAILED.UNPIN : PIN_FAILED.PIN,
      ),
    stop: () => {
      setStopping(true);
      setNote(undefined);
      write(
        () =>
          acts[ACT_KIND.AGENTS_STOP]({ agentId }).then((answer) => {
            if (!("failure" in answer) && agentAtWork(answer.agent.status)) {
              setStopping(false);
              setNote(STOP_NOTHING_YET);
            }

            return answer;
          }),
        {
          refused: (answer) => ("failure" in answer ? STOP_FAILED : undefined),
          unanswered: STOP_FAILED,
          inPlace: (words) => {
            setStopping(false);
            setNote(words);
          },
          went: BUZZ.MEDIUM,
        },
      );
    },
    stopping,
    archiveAsk,
    archive: (onArchived) => {
      setNote(undefined);
      void write(() => acts[ACT_KIND.AGENTS_ARCHIVE]({ agentId, archived: true }), {
        refused: (answer) => ("failure" in answer ? ACT_FAILED.ARCHIVE : undefined),
        unanswered: ACT_FAILED.ARCHIVE,
        went: BUZZ.SUCCESS,
      });
      onArchived();
    },
    unarchive: () => {
      if (unarchiving.current !== undefined) return unarchiving.current;

      if (broughtBack) return Promise.resolve(true);
      setNote(undefined);
      setBroughtBack(true);

      const going = write(() => acts[ACT_KIND.AGENTS_ARCHIVE]({ agentId, archived: false }), {
        refused: (answer) => ("failure" in answer ? UNARCHIVE_FAILED : undefined),
        unanswered: UNARCHIVE_FAILED,
        inPlace: (words) => {
          setBroughtBack(false);
          setNote(words);
        },
        went: BUZZ.SUCCESS,
      }).finally(() => {
        unarchiving.current = undefined;
      });

      unarchiving.current = going;

      return going;
    },
    broughtBack,
    deleteQuestion: (name) =>
      tasksOpened(agentId).then((opened) =>
        deleteAgentWords(name, agent?.archivedAt !== undefined, opened),
      ),
    remove: (onDeleted) =>
      send(
        () => acts[ACT_KIND.AGENTS_DELETE]({ agentId }),
        DELETE_FAILED,
        onDeleted,
        (failure) =>
          failure === AGENT_CALL_FAILURE.AGENT_NOT_READY ? ARCHIVE_NOT_READY : DELETE_FAILED,
      ),
    note,
    clearNote: () => setNote(undefined),
    leaving: heldOwnNote.letGo,
  };
}
