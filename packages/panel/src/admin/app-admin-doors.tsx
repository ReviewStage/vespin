import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { COLLECTION_STATE, ERROR_STATE_PLACEMENT, ErrorState } from "@repo/ui";
import { useMemo } from "react";
import { askAct } from "../act.js";
import { failureShown } from "../failure-report.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import {
  type AdminDoors,
  AdminDoorsProvider,
  type AdminReads,
  adminReadsAnswering,
} from "./admin-doors.js";
import { AdminCollectionPage } from "./chrome/page-header.js";
import { ADMIN_GATE_WORDS } from "./gate-words.js";

const APP_ADMIN_READS: AdminReads = adminReadsAnswering(
  (params) => askAct(ACT_KIND.ADMIN_READ, params),
  (id, favorite) => askAct(ACT_KIND.ADMIN_FAVORITE, { id, favorite }).catch(() => false),
);

function GateRefusal({ words }: { words: string }): React.JSX.Element {
  return (
    <AdminCollectionPage
      title="Admin"
      controls={null}
      filters={undefined}
      state={COLLECTION_STATE.ERROR}
      loadingLabel="Admin"
      error={
        <ErrorState
          failure={failureShown({
            surface: FAILURE_SURFACE.ADMIN_GATE,
            cause: FAILURE_CONDITION.REFUSED,
            refused: true,
          })}
          placement={ERROR_STATE_PLACEMENT.CENTERED}
        >
          {words}
        </ErrorState>
      }
    />
  );
}

const APP_ADMIN_DOORS: AdminDoors = {
  reads: APP_ADMIN_READS,
  gate: {
    heldAtGate: () => false,
    signedOut: () => <GateRefusal words={ADMIN_GATE_WORDS.SIGNED_OUT} />,
    forbidden: () => <GateRefusal words={ADMIN_GATE_WORDS.forbidden(undefined)} />,
  },
  address: {
    accountHref: () => undefined,
    workspaceHref: () => undefined,
    search: () => "",
    keepSearch: () => undefined,
    onSearchMoved: () => () => undefined,
  },
};

export function AppAdminDoors({ children }: { children: React.ReactNode }): React.JSX.Element {
  const openLink = useOpenLink();
  const doors = useMemo<AdminDoors>(() => ({ ...APP_ADMIN_DOORS, openLink }), [openLink]);

  return <AdminDoorsProvider value={doors}>{children}</AdminDoorsProvider>;
}
