import {
  type AutomationProposal,
  SETUP_PROPOSAL_KIND,
  type SetupProposal,
} from "@repo/features/setup-proposal-wire";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef } from "react";
import { useNewManagerDialog } from "./desktop/new-manager-dialog.js";
import { useSteadyDoor } from "./steady-door.js";
import { AUTOMATIONS_PAGE, type AutomationsPlace } from "./tasks/automations-place.js";
import type { TasksControl } from "./tasks/use-tasks-tab.js";

export interface ProposedAutomation {
  readonly subject: string;
  readonly request: AutomationProposal["request"];
}

interface ProposalEdits {
  readonly edit: (subject: string, proposal: SetupProposal) => void;
  readonly keptAutomation: (subject: string) => ProposedAutomation | undefined;
}

const ProposalEditContext = createContext<ProposalEdits | undefined>(undefined);

export function ProposalEditProvider({
  tasks,
  openAutomations,
  children,
}: {
  tasks: Pick<TasksControl, "newTask" | "workspace" | "workspaces" | "signedIn" | "agentView">;
  openAutomations: (place: AutomationsPlace) => void;
  children: ReactNode;
}): React.JSX.Element {
  const kept = useRef(new Map<string, ProposedAutomation>());

  const newManager = useNewManagerDialog({
    tasks,
    onOpen: (agentId, home) => tasks.agentView.onOpen(agentId, home),
  });

  const edit = useSteadyDoor((subject: string, proposal: SetupProposal) => {
    if (proposal.kind === SETUP_PROPOSAL_KIND.MANAGER) {
      newManager.ask({ subject, request: proposal.request });

      return;
    }

    kept.current.set(subject, { subject, request: proposal.request });
    openAutomations({ kind: AUTOMATIONS_PAGE.NEW, proposal: subject });
  });

  const keptAutomation = useCallback((subject: string) => kept.current.get(subject), []);
  const edits = useMemo(() => ({ edit, keptAutomation }), [edit, keptAutomation]);

  return (
    <ProposalEditContext value={edits}>
      {children}
      {newManager.dialog}
    </ProposalEditContext>
  );
}

export function useProposalEdit(): ProposalEdits["edit"] | undefined {
  return useContext(ProposalEditContext)?.edit;
}

export function useProposedAutomation(subject: string | undefined): ProposedAutomation | undefined {
  const edits = useContext(ProposalEditContext);

  return subject === undefined ? undefined : edits?.keptAutomation(subject);
}
