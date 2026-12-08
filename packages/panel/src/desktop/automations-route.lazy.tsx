import { createLazyRoute } from "@tanstack/react-router";
import { useAutomationsPlace } from "../automations-route.js";
import { FIND_PAGE, PageFind } from "../find-in-tab.js";
import { AUTOMATIONS_PAGE, type AutomationsPlace } from "../tasks/automations-place.js";
import { AutomationsPage } from "./automations-page.js";
import { useShellPlaces } from "./desktop-shell.js";

function automationsPlaceKey(place: AutomationsPlace): string {
  return place.kind === AUTOMATIONS_PAGE.EDIT ? place.automationId : place.kind;
}

function AutomationsRoutePlace(): React.JSX.Element {
  const { tasks, room, phoneAccount } = useShellPlaces(({ tasks, room, phoneAccount }) => ({
    tasks,
    room,
    phoneAccount,
  }));

  const { place } = useAutomationsPlace();

  return (
    <PageFind page={FIND_PAGE.AUTOMATIONS} at={automationsPlaceKey(place)} active={tasks.shown}>
      <AutomationsPage tasks={tasks} room={room} phoneStart={phoneAccount} />
    </PageFind>
  );
}

export const automationsLazyRoute = createLazyRoute("/places/$workspace/automation-pages")({
  component: AutomationsRoutePlace,
});
