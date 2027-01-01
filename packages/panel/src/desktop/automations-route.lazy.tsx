import { SURFACE_KIND } from "@repo/features/surface-open";
import { createLazyRoute } from "@tanstack/react-router";
import { useAutomationsPlace } from "../automations-route.js";
import { FIND_PAGE, PageFind } from "../find-in-tab.js";
import { PlaceholderScope } from "../placeholder-scope.js";
import { AUTOMATIONS_PAGE, type AutomationsPlace } from "../tasks/automations-place.js";
import { AutomationsPage } from "./automations-page.js";
import { useShellPlaces } from "./desktop-shell.js";

const AUTOMATIONS_SURFACES = [SURFACE_KIND.AUTOMATIONS] as const;

function automationsPlaceKey(place: AutomationsPlace): string {
  return place.kind === AUTOMATIONS_PAGE.EDIT ? place.automationId : place.kind;
}

function AutomationsRoutePlace(): React.JSX.Element {
  const { tasks, room, phoneBack } = useShellPlaces();
  const { place } = useAutomationsPlace();

  return (
    <PageFind page={FIND_PAGE.AUTOMATIONS} at={automationsPlaceKey(place)} active={tasks.shown}>
      <PlaceholderScope surfaces={AUTOMATIONS_SURFACES}>
        <AutomationsPage tasks={tasks} room={room} phoneStart={phoneBack} />
      </PlaceholderScope>
    </PageFind>
  );
}

export const automationsLazyRoute = createLazyRoute("/places/$workspace/automation-pages")({
  component: AutomationsRoutePlace,
});
