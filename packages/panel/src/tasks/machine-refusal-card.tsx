import { AGENT_TOOL } from "@repo/features/agent-tools";
import { MACHINE_UNREACHED, type MachineUnreached } from "@repo/features/machine-command-wire";
import { machineName } from "@repo/features/machine-name";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SENTRY_SEND_SPAN } from "@repo/features/sentry-tracing";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { type CallMachine, machineRefusalOf } from "@repo/features/tool-call-model";
import { ACT_KIND } from "@repo/host/acts";
import { BANNER_GLYPH, BUTTON_VARIANT, Button, NoticeCard, STATUS_TONE } from "@repo/ui";
import { personActor } from "@repo/ui/actor-model";
import { GLYPH } from "@repo/ui/icons";
import { ReplayWords } from "@repo/ui/session-replay-marks";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import type { UnparsedWireValue } from "@repo/wire";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type ReactNode, useContext, useRef, useState } from "react";
import { type ActResult, askAct, toastActFailure } from "../act.js";
import { sendMutation } from "../act-mutations.js";
import { ACTOR_SIZE, ActorMark, ActorRef } from "../actor-ref.js";
import { workspaceToolsQuery } from "../live-reads.js";
import { useThisMac } from "../machine-name.js";
import { useMemberDirectory } from "../member-directory.js";
import { showToast } from "../toast.js";
import { TranscriptAgent } from "./transcript-agent.js";
import { OnMachine } from "./transcript-blocks.js";
import { MachineGlyph } from "./workspace-machines.js";

const MACHINE_REFUSAL_WORDS = {
  OFFER: "Make one of these this agent's default and try again:",
  NO_OTHER: "No other machine can take it now.",
  USING: "Setting the default",
  REFUSED: "The default machine could not be changed.",
  UNSENT: "The default machine changed, but the agent could not be told to try again.",
} as const;

const MACHINE_TOOLS: ReadonlySet<string> = new Set([AGENT_TOOL.RUN_ON_MAC, AGENT_TOOL.COMPUTER]);

function tryAgainLine(machine: CallMachine): string {
  return `Try again on ${machine.name}, now your default machine (id "${machine.id}").`;
}

function WhyWords({
  why,
  machine,
}: {
  why: MachineUnreached;
  machine: CallMachine | undefined;
}): ReactNode {
  const { members, readerId, former } = useMemberDirectory();
  const name = machine === undefined ? undefined : <OnMachine machine={machine} />;

  switch (why) {
    case MACHINE_UNREACHED.OFFLINE:
      return (
        <>
          {name ?? "The machine"} is offline, or {PRODUCT_NAME} isn't running on it.
        </>
      );
    case MACHINE_UNREACHED.NO_COMMANDS:
      return <>{name ?? "The machine"} runs agents but takes no commands.</>;
    case MACHINE_UNREACHED.NOT_LET:
      return (
        <>
          This task's agents can't use{" "}
          {machine === undefined ? (
            "its owner's"
          ) : (
            <ActorRef
              actor={personActor(machine.owner, members, readerId, former)}
              sentence
              possessive
            />
          )}{" "}
          machines.
        </>
      );
    case MACHINE_UNREACHED.COMMANDS_NEVER:
      return <>{name ?? "The machine"} doesn't let agents run terminal commands.</>;
    case MACHINE_UNREACHED.APPS_OFF:
      return <>{name ?? "The machine"} doesn't let agents use apps.</>;
    case MACHINE_UNREACHED.DEFAULT_GONE:
      return "This agent's default machine was removed, or its owner no longer lets this task's or Manager's agents use it.";
    case MACHINE_UNREACHED.UNKNOWN_MACHINE:
      return "The agent named a machine this task's agents can't use.";
    case MACHINE_UNREACHED.NO_MACHINE:
      return "None of the machines this agent may use could take it.";
    case MACHINE_UNREACHED.NO_MAC:
      return `This agent's owner has no Mac connected to ${PRODUCT_NAME}.`;
    case MACHINE_UNREACHED.OWN_SHELL:
      return (
        <>
          This agent runs on {name ?? "that machine"} itself, so it runs commands there in its own
          shell.
        </>
      );
  }
}

function refused(words: string, agentId: string, cause: unknown): void {
  showToast({
    replayUnmasked: true,
    words,
    tone: STATUS_TONE.DANGER,
    failure: { surface: FAILURE_SURFACE.ACT, cause, about: { agentId } },
  });
}

async function moveDefault(
  agentId: string,
  machine: CallMachine,
  send: (line: string) => Promise<ActResult<typeof ACT_KIND.AGENTS_MESSAGE>>,
): Promise<boolean> {
  const answer = await askAct(ACT_KIND.AGENTS_SET_DEFAULT_MACHINE, {
    agentId,
    machineId: machine.id,
  });

  if ("failure" in answer) {
    refused(MACHINE_REFUSAL_WORDS.REFUSED, agentId, answer);

    return false;
  }

  const sent = await send(tryAgainLine(machine)).catch((cause: unknown) => ({ failure: cause }));

  if (!("failure" in sent)) return true;
  refused(MACHINE_REFUSAL_WORDS.UNSENT, agentId, sent.failure);

  return false;
}

export function MachineRefusalCard({
  tool,
  output,
}: {
  tool: string;
  output: UnparsedWireValue | undefined;
}): ReactNode {
  const agentId = useContext(TranscriptAgent);
  const thisMac = useThisMac();
  const { members, readerId, former } = useMemberDirectory();
  const taken = useRef(false);
  const [pressed, setPressed] = useState<{ id: string; moved: boolean } | undefined>(undefined);
  const press = useAsyncAction(rejectionWords);
  const listing = useQuery(workspaceToolsQuery(agentId)).data?.machines;

  const { mutateAsync: sendMessage } = useMutation(
    sendMutation(ACT_KIND.AGENTS_MESSAGE, () => SENTRY_SEND_SPAN.AGENT_SEND),
  );

  const refusal = MACHINE_TOOLS.has(tool) ? machineRefusalOf(output) : undefined;

  if (refusal === undefined) return null;
  const { others } = refusal;
  const listed = others.map((machine) => ({ deviceId: machine.id, name: machine.name }));

  const use = (machine: CallMachine) => {
    if (agentId === undefined || taken.current) return;
    taken.current = true;
    setPressed({ id: machine.id, moved: false });

    const send = (text: string) => sendMessage({ agentId, text, clientKey: crypto.randomUUID() });

    void press.run(() =>
      moveDefault(agentId, machine, send).then(
        (went) => {
          taken.current = went;
          setPressed(went ? { id: machine.id, moved: true } : undefined);
        },
        (cause: unknown) => {
          taken.current = false;
          setPressed(undefined);
          toastActFailure({
            surface: FAILURE_SURFACE.ACT,
            act: ACT_KIND.AGENTS_SET_DEFAULT_MACHINE,
            cause,
            about: { agentId },
          });
        },
      ),
    );
  };

  const offers =
    agentId === undefined || others.length === 0
      ? undefined
      : others.map((machine) => (
          <Button
            key={machine.id}
            variant={BUTTON_VARIANT.OUTLINE}
            icon={
              <MachineGlyph
                machine={{
                  online: listing?.find((listed) => listed.id === machine.id)?.online ?? true,
                }}
              />
            }
            {...(pressed?.id === machine.id && !pressed.moved
              ? { busy: true, busyLabel: MACHINE_REFUSAL_WORDS.USING }
              : undefined)}
            disabled={pressed !== undefined}
            onClick={() => use(machine)}
          >
            {machine.owner.userId === readerId ? null : (
              <>
                <ActorMark
                  actor={personActor(machine.owner, members, readerId, former)}
                  size={ACTOR_SIZE.INLINE}
                />{" "}
              </>
            )}
            <ReplayWords masked>
              {machineName({ deviceId: machine.id, name: machine.name }, listed, thisMac)}
            </ReplayWords>
          </Button>
        ));

  return (
    <div className="mt-list-gap mr-0 mb-item-gap ml-transcript-gutter">
      <NoticeCard
        tone={STATUS_TONE.DANGER}
        glyph={<GLYPH.FAILED />}
        glyphLook={BANNER_GLYPH.MARK}
        actions={offers === undefined ? undefined : <>{offers}</>}
        title={<WhyWords why={refusal.why} machine={refusal.machine} />}
        line={others.length === 0 ? MACHINE_REFUSAL_WORDS.NO_OTHER : MACHINE_REFUSAL_WORDS.OFFER}
      />
    </div>
  );
}
