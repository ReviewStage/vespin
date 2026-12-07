import { signedInAccountId } from "@repo/credentials/snapshot";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { DESKTOP_DOWNLOAD_URL } from "@repo/features/desktop-download";
import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { MACHINE_UNREACHED, type MachineUnreached } from "@repo/features/machine-command-wire";
import { machineName } from "@repo/features/machine-name";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SENTRY_SEND_SPAN } from "@repo/features/sentry-tracing";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  type CallMachine,
  type MachineRefusal,
  macConnectOf,
  machineRefusalOf,
} from "@repo/features/tool-call-model";
import { ACT_KIND } from "@repo/host/acts";
import {
  BANNER_GLYPH,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  type ButtonSize,
  LIST_VARIANT,
  List,
  ListRow,
  MacDownloadLink,
  NoticeCard,
  STATUS_TONE,
} from "@repo/ui";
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
import { browserOnMac } from "../app-platform.js";
import { LINK_COPY, useCopyToast } from "../copy-feedback.js";
import { machinesQuery, workspaceToolsQuery } from "../live-reads.js";
import { useThisMac } from "../machine-name.js";
import { useMemberDirectory } from "../member-directory.js";
import { showToast } from "../toast.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { TranscriptAgent } from "./transcript-agent.js";
import { OnMachine } from "./transcript-blocks.js";
import { useKnownNames } from "./use-known-names.js";
import { MachineGlyph } from "./workspace-machines.js";

const MACHINE_REFUSAL_WORDS = {
  OFFER: "Make one of these this agent's default and try again:",
  NO_OTHER: "No other machine can take it now.",
  USING: "Setting the default",
  REFUSED: "The default machine could not be changed.",
  UNSENT: "The default machine changed, but the agent could not be told to try again.",
} as const;

const MAC_CONNECT_WORDS = {
  LABEL: "Connect your Mac",
  SOME_AGENT: "This agent",
  NEEDS: "needs your Mac",
  LOOKED: "looked for your Mac",
  GET_APP: `Get the ${PRODUCT_NAME} app and sign in. The agent can then use your Mac, but only as you allow.`,
  ELSEWHERE: `The ${PRODUCT_NAME} app runs on Apple silicon, macOS 14 or later. Download it on your Mac and sign in.`,
  COPY_LINK: "Copy download link",
  HAS_NONE: "hasn't connected a Mac",
  RUNS_ON: "runs this on",
  CONNECTED: "is connected",
  TRY_AGAIN: "Try again on",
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
      return `The member this agent's calls go to has no Mac connected to ${PRODUCT_NAME}.`;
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

function useDefaultOffers(others: readonly CallMachine[], size?: ButtonSize) {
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

  const pressing = (machine: CallMachine) => pressed?.id === machine.id && !pressed.moved;

  const listed = others.map((machine) => ({ deviceId: machine.id, name: machine.name }));

  const offers =
    agentId === undefined || others.length === 0
      ? undefined
      : others.map((machine) => (
          <Button
            key={machine.id}
            size={size}
            variant={BUTTON_VARIANT.OUTLINE}
            icon={
              <MachineGlyph
                machine={{
                  online: listing?.find((listed) => listed.id === machine.id)?.online ?? true,
                }}
              />
            }
            {...(pressing(machine)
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

  return {
    use,
    offers,
    pressing,
    pressed: pressed !== undefined,
  };
}

function RefusalCard({ refusal }: { refusal: MachineRefusal }): ReactNode {
  const { others } = refusal;
  const { offers } = useDefaultOffers(others);

  return (
    <NoticeCard
      tone={STATUS_TONE.DANGER}
      glyph={<GLYPH.FAILED />}
      glyphLook={BANNER_GLYPH.MARK}
      actions={offers}
      title={<WhyWords why={refusal.why} machine={refusal.machine} />}
      line={others.length === 0 ? MACHINE_REFUSAL_WORDS.NO_OTHER : MACHINE_REFUSAL_WORDS.OFFER}
    />
  );
}

function useOwnMac(
  owner: CallMachine["owner"],
  accountId: string | undefined,
): CallMachine | undefined {
  const own = owner.userId === accountId;
  const machines = useQuery(machinesQuery(own ? accountId : undefined)).data;

  const mac = machines?.find(
    (machine) => machine.platform === DEVICE_PLATFORM.DARWIN && machine.listening,
  );

  return mac === undefined ? undefined : { id: mac.id, name: mac.name, owner };
}

function ConnectRow({
  leading,
  title,
  description,
  actions,
}: {
  leading: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}): ReactNode {
  return (
    <List label={MAC_CONNECT_WORDS.LABEL} variant={LIST_VARIANT.CARD} fingerTall>
      <ListRow leading={leading} title={title} description={description} actions={actions} />
    </List>
  );
}

function MacConnectCard({
  owner,
  refused,
  others,
}: {
  owner: CallMachine["owner"];
  refused: boolean;
  others: readonly CallMachine[];
}): ReactNode {
  const agentId = useContext(TranscriptAgent);
  const { members, readerId, former } = useMemberDirectory();
  const named = useKnownNames().agents.get(agentId ?? "");
  const agent = named ?? MAC_CONNECT_WORDS.SOME_AGENT;
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const mac = useOwnMac(owner, accountId);
  const { use, offers, pressing, pressed } = useDefaultOffers(others, BUTTON_SIZE.COMPACT);
  const copyLink = useCopyToast();

  if (owner.userId !== accountId) {
    const person = personActor(owner, members, readerId, former);

    return (
      <ConnectRow
        leading={<GLYPH.DESKTOP />}
        title={
          <>
            <ActorRef actor={person} sentence /> {MAC_CONNECT_WORDS.HAS_NONE}
          </>
        }
        description={
          <>
            <ReplayWords masked>{agent}</ReplayWords> {MAC_CONNECT_WORDS.RUNS_ON}{" "}
            <ActorRef actor={person} possessive /> Mac.
          </>
        }
        actions={offers}
      />
    );
  }

  if (mac !== undefined) {
    return (
      <ConnectRow
        leading={<MachineGlyph machine={{ online: true }} />}
        title={
          <>
            <ReplayWords masked>{mac.name}</ReplayWords> {MAC_CONNECT_WORDS.CONNECTED}
          </>
        }
        actions={
          refused ? (
            <Button
              size={BUTTON_SIZE.COMPACT}
              variant={BUTTON_VARIANT.OUTLINE}
              {...(pressing(mac)
                ? { busy: true, busyLabel: MACHINE_REFUSAL_WORDS.USING }
                : undefined)}
              disabled={pressed}
              onClick={() => use(mac)}
            >
              {MAC_CONNECT_WORDS.TRY_AGAIN} <ReplayWords masked>{mac.name}</ReplayWords>
            </Button>
          ) : undefined
        }
      />
    );
  }

  const onMac = browserOnMac();

  return (
    <ConnectRow
      leading={<GLYPH.DESKTOP />}
      title={
        <>
          <ReplayWords masked>{agent}</ReplayWords>{" "}
          {refused ? MAC_CONNECT_WORDS.NEEDS : MAC_CONNECT_WORDS.LOOKED}
        </>
      }
      description={onMac ? MAC_CONNECT_WORDS.GET_APP : MAC_CONNECT_WORDS.ELSEWHERE}
      actions={
        <>
          {onMac ? (
            <MacDownloadLink size={BUTTON_SIZE.COMPACT} />
          ) : (
            <Button
              size={BUTTON_SIZE.COMPACT}
              variant={BUTTON_VARIANT.OUTLINE}
              icon={<GLYPH.LINK />}
              onClick={() => copyLink(DESKTOP_DOWNLOAD_URL, LINK_COPY.COPIED)}
            >
              {MAC_CONNECT_WORDS.COPY_LINK}
            </Button>
          )}
          {offers}
        </>
      }
    />
  );
}

export function MachineCallCard({
  tool,
  output,
}: {
  tool: string;
  output: UnparsedWireValue | undefined;
}): ReactNode {
  const owner = macConnectOf(tool, output);
  const refusal = MACHINE_TOOLS.has(tool) ? machineRefusalOf(output) : undefined;

  if (owner === undefined && refusal === undefined) return null;

  return (
    <div className="mt-list-gap mr-0 mb-item-gap ml-transcript-gutter">
      {owner === undefined ? (
        refusal === undefined ? null : (
          <RefusalCard refusal={refusal} />
        )
      ) : (
        <MacConnectCard
          owner={owner}
          refused={refusal !== undefined}
          others={refusal?.others ?? []}
        />
      )}
    </div>
  );
}
