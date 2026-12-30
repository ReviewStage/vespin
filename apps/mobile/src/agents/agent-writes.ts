import {
  ARCHIVE_FAILED,
  ARCHIVE_NOT_READY,
  DELETE_FAILED,
  PIN_FAILED,
  RENAME_FAILED,
  UNARCHIVE_FAILED,
} from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { ACT_KIND } from "@repo/host/acts";
import type { ActPortClient } from "@repo/host/contract";
import { BUZZ } from "@repo/ui-native/haptics-model";
import type { InPlace } from "../refusal-place.js";
import type { Write } from "../use-write.js";
import { WRITE_SUBJECT } from "../write-subject.js";

type AgentWriteActs = Pick<
  ActPortClient,
  | typeof ACT_KIND.AGENTS_RENAME
  | typeof ACT_KIND.AGENTS_PIN
  | typeof ACT_KIND.AGENTS_ARCHIVE
  | typeof ACT_KIND.AGENTS_DELETE
>;

interface AgentWriteRefusal {
  readonly inPlace?: InPlace;
  readonly retry?: boolean;
}

export interface AgentWrites {
  readonly rename: (agentId: string, title: string, refusal: AgentWriteRefusal) => Promise<boolean>;
  readonly pin: (agentId: string, pinned: boolean, refusal: AgentWriteRefusal) => Promise<boolean>;
  readonly archive: (agentId: string, refusal: AgentWriteRefusal) => Promise<boolean>;
  readonly unarchive: (agentId: string, refusal: AgentWriteRefusal) => Promise<boolean>;
  readonly remove: (agentId: string, refusal: AgentWriteRefusal) => Promise<boolean>;
}

export function agentWrites(acts: AgentWriteActs, write: Write): AgentWrites {
  return {
    rename: (agentId, title, refusal) =>
      write(() => acts[ACT_KIND.AGENTS_RENAME]({ agentId, title }), {
        refused: (answer) => ("failure" in answer ? RENAME_FAILED : undefined),
        unanswered: RENAME_FAILED,
        subject: { kind: WRITE_SUBJECT.AGENT_NAME, id: agentId },
        went: BUZZ.SUCCESS,
        ...refusal,
      }),
    pin: (agentId, pinned, refusal) => {
      const failed = pinned ? PIN_FAILED.PIN : PIN_FAILED.UNPIN;

      return write(() => acts[ACT_KIND.AGENTS_PIN]({ agentId, pinned }), {
        refused: (answer) => ("failure" in answer ? failed : undefined),
        unanswered: failed,
        subject: { kind: WRITE_SUBJECT.AGENT_PIN, id: agentId },
        went: BUZZ.LIGHT,
        ...refusal,
      });
    },
    archive: (agentId, refusal) =>
      write(() => acts[ACT_KIND.AGENTS_ARCHIVE]({ agentId, archived: true }), {
        refused: (answer) => ("failure" in answer ? ARCHIVE_FAILED : undefined),
        unanswered: ARCHIVE_FAILED,
        went: BUZZ.WARNING,
        ...refusal,
      }),
    unarchive: (agentId, refusal) =>
      write(() => acts[ACT_KIND.AGENTS_ARCHIVE]({ agentId, archived: false }), {
        refused: (answer) => ("failure" in answer ? UNARCHIVE_FAILED : undefined),
        unanswered: UNARCHIVE_FAILED,
        went: BUZZ.SUCCESS,
        ...refusal,
      }),
    remove: (agentId, refusal) =>
      write(() => acts[ACT_KIND.AGENTS_DELETE]({ agentId }), {
        refused: (answer) => {
          if (!("failure" in answer)) return undefined;

          return answer.failure === AGENT_CALL_FAILURE.AGENT_NOT_READY
            ? ARCHIVE_NOT_READY
            : DELETE_FAILED;
        },
        unanswered: DELETE_FAILED,
        went: BUZZ.WARNING,
        ...refusal,
      }),
  };
}
