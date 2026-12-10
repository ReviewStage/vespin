import { createLazyRoute } from "@tanstack/react-router";
import { useShellPlaces } from "./desktop-shell.js";
import { MachinesPage } from "./machines-page.js";
import { PhoneBack } from "./phone-head.js";

function MachinesRoutePlace(): React.JSX.Element {
  const { tasks, room, away } = useShellPlaces();

  return <MachinesPage tasks={tasks} room={room} phoneStart={<PhoneBack back={away} />} />;
}

export const machinesLazyRoute = createLazyRoute("/places/$workspace/machines")({
  component: MachinesRoutePlace,
});
