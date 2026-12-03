import { useNavigate, useRouter } from "@tanstack/react-router";
import { placeParamsOf } from "./places/place-params.js";
import { useRoutedExits } from "./places/routed-exits.js";
import { ROUTED_PLACE, routedPlaceOf, useWindowPlace } from "./places/routed-places.js";
import { useRouteAccess } from "./route-gates.js";

export interface AgentRoute {
  readonly agentId: string | undefined;
  readonly workspace: string | undefined;
  readonly onOpen: (agentId: string, workspace: string) => void;
}

export function useAgentRoute(): AgentRoute {
  const exits = useRoutedExits();
  const router = useRouter();
  const navigate = useNavigate();
  const here = useWindowPlace();
  const access = useRouteAccess();
  const open = here.place === ROUTED_PLACE.AGENT;
  const agentId = open ? here.params.agentId : undefined;
  const workspace = open ? here.params.workspace : undefined;

  const onOpen = (to: string, toWorkspace: string) => {
    const matches = router.matchRoutes(router.history.location.pathname);
    const params = placeParamsOf(matches);
    const standing = routedPlaceOf(matches, access) === ROUTED_PLACE.AGENT;

    if (standing && params.agentId === to && params.workspace === toWorkspace) {
      exits.stay();

      return;
    }

    void navigate({
      to: "/$workspace/agent/$agentId",
      params: { workspace: toWorkspace, agentId: to },
    });
  };

  return { agentId, workspace, onOpen };
}
