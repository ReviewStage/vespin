import { AGENT_CALL_FAILURE, type AgentAgentAnswer } from "@repo/features/agent-view";
import { Effect } from "effect";
import type { AgentNotices } from "../agent-notices.js";
import { AGENT_ACT_KIND, AGENT_ACTS } from "../contract/index.js";
import type { HostActTable } from "../host-acts.js";
import { actPort, refuseUnlessPanel } from "./base.js";
import { declaredAnswer } from "./declared-acts.js";

export interface AgentProceduresDependencies {
  acts: Pick<HostActTable<typeof AGENT_ACTS>, NotedAgentAct>;
  notices: Pick<
    AgentNotices,
    "observeAgents" | "observeStatus" | "observeMessaged" | "observeTaskGone" | "shown" | "seen"
  >;
}

type NotedAgentAct =
  | "AGENTS_LIST"
  | "AGENTS_START"
  | "AGENTS_MESSAGES"
  | "AGENTS_MESSAGE"
  | "AGENTS_CHOOSE"
  | "AGENTS_RENAME"
  | "AGENTS_SERVERS"
  | "AGENTS_PERMISSION_MODE"
  | "AGENTS_FACE"
  | "AGENTS_MANAGER_CHANGE"
  | "AGENTS_STOP"
  | "AGENTS_REWIND"
  | "AGENTS_CLEAR"
  | "AGENTS_RESET_SANDBOX"
  | "AGENTS_ARCHIVE"
  | "AGENTS_PIN";

function noted<Answer, E>(
  answer: Effect.Effect<Answer, E>,
  note: (answer: Answer) => void,
): Effect.Effect<Answer, E> {
  return Effect.tap(answer, (value) => Effect.sync(() => note(value)));
}

export function agentProcedures(dependencies: AgentProceduresDependencies) {
  const { acts, notices } = dependencies;

  const notedAgent = <E>(answer: Effect.Effect<AgentAgentAnswer, E>) =>
    noted(answer, (value) => {
      if ("agent" in value) notices.observeAgents([value.agent]);
    });

  return {
    [AGENT_ACT_KIND.AGENTS_LIST]: actPort[AGENT_ACT_KIND.AGENTS_LIST].effect(function* ({ input }) {
      return yield* noted(
        declaredAnswer(AGENT_ACTS.AGENTS_LIST, acts.AGENTS_LIST, input),
        (answer) => {
          if ("agents" in answer) notices.observeAgents(answer.agents);
          else if (answer.failure === AGENT_CALL_FAILURE.NOT_FOUND) {
            notices.observeTaskGone(input.taskId);
          }
        },
      );
    }),
    [AGENT_ACT_KIND.AGENTS_START]: actPort[AGENT_ACT_KIND.AGENTS_START].effect(function* ({
      input,
    }) {
      return yield* notedAgent(declaredAnswer(AGENT_ACTS.AGENTS_START, acts.AGENTS_START, input));
    }),
    [AGENT_ACT_KIND.AGENTS_MESSAGES]: actPort[AGENT_ACT_KIND.AGENTS_MESSAGES].effect(function* ({
      input,
    }) {
      return yield* noted(
        declaredAnswer(AGENT_ACTS.AGENTS_MESSAGES, acts.AGENTS_MESSAGES, input),
        (answer) => {
          if ("status" in answer && input.callId === undefined) {
            notices.observeStatus(input.agentId, answer.status);
          }
        },
      );
    }),
    [AGENT_ACT_KIND.AGENTS_MESSAGE]: actPort[AGENT_ACT_KIND.AGENTS_MESSAGE].effect(function* ({
      input,
    }) {
      return yield* noted(
        declaredAnswer(AGENT_ACTS.AGENTS_MESSAGE, acts.AGENTS_MESSAGE, input),
        (answer) => {
          if ("agent" in answer) notices.observeMessaged(answer.agent);
        },
      );
    }),
    [AGENT_ACT_KIND.AGENTS_CHOOSE]: actPort[AGENT_ACT_KIND.AGENTS_CHOOSE].effect(function* ({
      input,
    }) {
      return yield* notedAgent(declaredAnswer(AGENT_ACTS.AGENTS_CHOOSE, acts.AGENTS_CHOOSE, input));
    }),
    [AGENT_ACT_KIND.AGENTS_RENAME]: actPort[AGENT_ACT_KIND.AGENTS_RENAME].effect(function* ({
      input,
    }) {
      return yield* notedAgent(declaredAnswer(AGENT_ACTS.AGENTS_RENAME, acts.AGENTS_RENAME, input));
    }),
    [AGENT_ACT_KIND.AGENTS_SERVERS]: actPort[AGENT_ACT_KIND.AGENTS_SERVERS].effect(function* ({
      input,
    }) {
      return yield* notedAgent(
        declaredAnswer(AGENT_ACTS.AGENTS_SERVERS, acts.AGENTS_SERVERS, input),
      );
    }),
    [AGENT_ACT_KIND.AGENTS_PERMISSION_MODE]: actPort[AGENT_ACT_KIND.AGENTS_PERMISSION_MODE].effect(
      function* ({ input }) {
        return yield* notedAgent(
          declaredAnswer(AGENT_ACTS.AGENTS_PERMISSION_MODE, acts.AGENTS_PERMISSION_MODE, input),
        );
      },
    ),
    [AGENT_ACT_KIND.AGENTS_FACE]: actPort[AGENT_ACT_KIND.AGENTS_FACE].effect(function* ({ input }) {
      return yield* notedAgent(declaredAnswer(AGENT_ACTS.AGENTS_FACE, acts.AGENTS_FACE, input));
    }),
    [AGENT_ACT_KIND.AGENTS_MANAGER_CHANGE]: actPort[AGENT_ACT_KIND.AGENTS_MANAGER_CHANGE].effect(
      function* ({ input }) {
        return yield* notedAgent(
          declaredAnswer(AGENT_ACTS.AGENTS_MANAGER_CHANGE, acts.AGENTS_MANAGER_CHANGE, input),
        );
      },
    ),
    [AGENT_ACT_KIND.AGENTS_STOP]: actPort[AGENT_ACT_KIND.AGENTS_STOP].effect(function* ({ input }) {
      return yield* notedAgent(declaredAnswer(AGENT_ACTS.AGENTS_STOP, acts.AGENTS_STOP, input));
    }),
    [AGENT_ACT_KIND.AGENTS_REWIND]: actPort[AGENT_ACT_KIND.AGENTS_REWIND].effect(function* ({
      input,
    }) {
      return yield* notedAgent(declaredAnswer(AGENT_ACTS.AGENTS_REWIND, acts.AGENTS_REWIND, input));
    }),
    [AGENT_ACT_KIND.AGENTS_CLEAR]: actPort[AGENT_ACT_KIND.AGENTS_CLEAR].effect(function* ({
      input,
    }) {
      return yield* notedAgent(declaredAnswer(AGENT_ACTS.AGENTS_CLEAR, acts.AGENTS_CLEAR, input));
    }),
    [AGENT_ACT_KIND.AGENTS_RESET_SANDBOX]: actPort[AGENT_ACT_KIND.AGENTS_RESET_SANDBOX].effect(
      function* ({ input }) {
        return yield* notedAgent(
          declaredAnswer(AGENT_ACTS.AGENTS_RESET_SANDBOX, acts.AGENTS_RESET_SANDBOX, input),
        );
      },
    ),
    [AGENT_ACT_KIND.AGENTS_ARCHIVE]: actPort[AGENT_ACT_KIND.AGENTS_ARCHIVE].effect(function* ({
      input,
    }) {
      return yield* notedAgent(
        declaredAnswer(AGENT_ACTS.AGENTS_ARCHIVE, acts.AGENTS_ARCHIVE, input),
      );
    }),
    [AGENT_ACT_KIND.AGENTS_PIN]: actPort[AGENT_ACT_KIND.AGENTS_PIN].effect(function* ({ input }) {
      return yield* notedAgent(declaredAnswer(AGENT_ACTS.AGENTS_PIN, acts.AGENTS_PIN, input));
    }),
    [AGENT_ACT_KIND.AGENTS_SHOWN]: actPort[AGENT_ACT_KIND.AGENTS_SHOWN].effect(function* ({
      input,
      context,
      errors,
    }) {
      yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());
      notices.shown(input.agentId);
    }),
    [AGENT_ACT_KIND.AGENTS_SEEN]: actPort[AGENT_ACT_KIND.AGENTS_SEEN].effect(function* ({
      input,
      context,
      errors,
    }) {
      yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());
      notices.seen(input.agentId);
    }),
  };
}
