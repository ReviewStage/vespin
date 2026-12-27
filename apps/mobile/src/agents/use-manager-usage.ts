import {
  AGENT_CREDENTIAL_SOURCE,
  type AgentCredentialSource,
  type ListedAgent,
} from "@repo/features/agent-wire";
import { MANAGER_USAGE_WORDS, managerUsage } from "@repo/features/manager-usage-view";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccountId, selectWorkspaces } from "@repo/host/app-state-reads";
import { BUZZ, type PickOption } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { heldNote } from "../refusal-place.js";
import { useWrite } from "../use-write.js";

export interface ManagerUsagePick {
  readonly options: readonly (PickOption & { readonly id: AgentCredentialSource })[];
  readonly picked: AgentCredentialSource;
  readonly pickedLabel: string;
  readonly line: string;
  readonly note: string | undefined;
  readonly refusals: number;
  readonly canChange: boolean;
  readonly pick: (id: string) => void;
}

export function useManagerUsage(agent: ListedAgent): ManagerUsagePick {
  const acts = useHostActs();
  const write = useWrite();
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const { data: workspaces } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const [note, setNote] = useState<string | undefined>(undefined);
  const [heldOwnNote] = useState(() => heldNote(setNote));
  useEffect(() => {
    heldOwnNote.hold();

    return heldOwnNote.letGo;
  }, [heldOwnNote]);
  const writes = useRef(0);
  const [refusals, setRefusals] = useState(0);

  const workspace = workspaces?.find((each) => each.id === agent.workspaceId);
  const usage = managerUsage(agent, readerId, workspace);
  const { before, ownerName = "", after = "" } = usage.line;

  const options = [
    { id: AGENT_CREDENTIAL_SOURCE.OWNER, label: usage.ownerLabel },
    { id: AGENT_CREDENTIAL_SOURCE.WORKSPACE, label: MANAGER_USAGE_WORDS.WORKSPACE },
  ];

  const pick = (id: string) => {
    const credentialSource = options.find((option) => option.id === id)?.id;

    if (!usage.canChange || credentialSource === undefined) return;

    writes.current += 1;
    const sent = writes.current;
    setNote(undefined);
    void write(
      () => acts[ACT_KIND.AGENTS_MANAGER_CHANGE]({ agentId: agent.id, credentialSource }),
      {
        refused: (answer) => ("failure" in answer ? MANAGER_USAGE_WORDS.FAILED : undefined),
        unanswered: MANAGER_USAGE_WORDS.FAILED,
        went: BUZZ.SUCCESS,
        inPlace: (words, noticed, failure) =>
          sent === writes.current ? heldOwnNote.inPlace(words, noticed, failure) : undefined,
      },
    ).then((went) => {
      if (!went && sent === writes.current) setRefusals((count) => count + 1);
    });
  };

  return {
    options,
    picked: usage.source,
    pickedLabel:
      usage.source === AGENT_CREDENTIAL_SOURCE.WORKSPACE
        ? MANAGER_USAGE_WORDS.WORKSPACE
        : usage.ownerLabel,
    line: `${before}${ownerName}${after}`,
    note,
    refusals,
    canChange: usage.canChange,
    pick,
  };
}
