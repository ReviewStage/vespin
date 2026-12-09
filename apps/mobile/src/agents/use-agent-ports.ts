import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  AGENT_PORTS_WORDS,
  type HostedPorts,
  hostedPorts,
  PORT_ACT,
  PORTS_LOOK_EVERY_MS,
  type PortRow,
  portRows,
  type SharedPort,
} from "@repo/features/agent-ports-model";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import type { AgentSharedPortAnswerView } from "@repo/features/port-forward-acts";
import { ACT_KIND } from "@repo/host/acts";
import { BUZZ, buzz } from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { setStringAsync } from "expo-clipboard";
import { useRef, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useWrite } from "../use-write.js";
import { useFollowedAgent } from "./use-agent.js";

const QUERY_ROOT = {
  PORTS: "agent-ports",
  SHARED: "agent-shared-port",
} as const;

export function useAgentHasPorts(agentId: string): boolean {
  const agent = useFollowedAgent(agentId);

  return agent !== undefined && agent.machine !== AGENT_MACHINE.DEVICE;
}

export function useAgentSharedPort(agentId: string): SharedPort | undefined {
  const acts = useHostActs();
  const hasPorts = useAgentHasPorts(agentId);

  const { data: accountId } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  const { data: linked } = useQuery({
    queryKey: [QUERY_ROOT.SHARED, accountId, agentId],
    enabled: hasPorts,
    retry: false,
    queryFn: () => acts[ACT_KIND.AGENTS_PORT_SHARED]({ agentId }),
  });

  return hostedPorts(undefined, linked).shared;
}

export interface AgentPorts {
  readonly rows: readonly PortRow[];
  readonly none: string;
  readonly linkNote: string | undefined;
  readonly share: (port: number | null) => void;
  readonly copy: (url: string) => void;
  readonly note: string | undefined;
}

const NOT_COPIED = "The link could not be copied.";

const LINK_UNMINTED = "";

interface PickedShare {
  readonly port: number | null;
}

function pickedView(view: HostedPorts, picked: PickedShare | undefined): HostedPorts {
  if (picked === undefined) return view;

  if (picked.port === null) return { ...view, shared: undefined, linkRead: true };

  return { ...view, shared: { port: picked.port, url: LINK_UNMINTED }, linkRead: true };
}

function drawnRow(row: PortRow): PortRow {
  if (row.url !== LINK_UNMINTED) return row;

  return { ...row, acts: row.acts.filter((act) => act === PORT_ACT.STOP_SHARING) };
}

export function useAgentPorts(agentId: string): AgentPorts {
  const acts = useHostActs();
  const write = useWrite();
  const queries = useQueryClient();
  const [note, setNote] = useState<string | undefined>(undefined);
  const [picked, setPicked] = useState<PickedShare | undefined>(undefined);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const newest = useRef(0);

  const { data: accountId } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  const sharedKey = [QUERY_ROOT.SHARED, accountId, agentId];

  const { data: listed } = useQuery({
    queryKey: [QUERY_ROOT.PORTS, accountId, agentId],
    refetchInterval: PORTS_LOOK_EVERY_MS,
    retry: false,
    queryFn: () => acts[ACT_KIND.AGENTS_PORTS]({ agentId }),
  });

  const { data: linked } = useQuery({
    queryKey: sharedKey,
    refetchInterval: PORTS_LOOK_EVERY_MS,
    retry: false,
    queryFn: () => acts[ACT_KIND.AGENTS_PORT_SHARED]({ agentId }),
  });

  const view = pickedView(hostedPorts(listed, linked), picked);

  const laid = (shared: AgentSharedPortAnswerView) =>
    queries
      .cancelQueries({ queryKey: sharedKey })
      .then(() => queries.setQueryData(sharedKey, shared));

  const sayFor = (turn: number) => (words: string) => {
    if (turn === newest.current) setNote(words);
  };

  const sent = (port: number | null, turn: number): Promise<boolean> => {
    if (port === null) {
      return write(
        () =>
          acts[ACT_KIND.AGENTS_PORT_UNSHARE]({ agentId }).then(async (answer) => {
            if ("shared" in answer) await laid(answer);

            return answer;
          }),
        {
          refused: (answer) => ("shared" in answer ? undefined : AGENT_PORTS_WORDS.NOT_UNSHARED),
          unanswered: AGENT_PORTS_WORDS.NOT_UNSHARED,
          inPlace: sayFor(turn),
          went: BUZZ.SUCCESS,
        },
      );
    }

    return write(
      () =>
        acts[ACT_KIND.AGENTS_PORT_SHARE]({ agentId, port }).then(async (answer) => {
          if ("url" in answer) await laid({ shared: { port, url: answer.url }, shareable: true });

          return answer;
        }),
      {
        refused: (answer) => ("url" in answer ? undefined : AGENT_PORTS_WORDS.NOT_SHARED),
        unanswered: AGENT_PORTS_WORDS.NOT_SHARED,
        inPlace: sayFor(turn),
        went: BUZZ.SUCCESS,
      },
    );
  };

  const share = (port: number | null) => {
    newest.current += 1;
    const turn = newest.current;
    setNote(undefined);
    setPicked({ port });

    queue.current = queue.current.then(async () => {
      if (turn !== newest.current) return;
      await sent(port, turn);

      if (turn === newest.current) setPicked(undefined);
    });
  };

  const copy = (url: string) => {
    setNote(undefined);
    setStringAsync(url)
      .then(() => buzz(BUZZ.SUCCESS))
      .catch((cause: unknown) => {
        console.error(NOT_COPIED, cause);
        setNote(NOT_COPIED);
      });
  };

  return {
    rows: portRows(view).map(drawnRow),
    none: view.none,
    linkNote: view.linkFailed ? AGENT_PORTS_WORDS.LINK_NOT_READ : undefined,
    share,
    copy,
    note,
  };
}
