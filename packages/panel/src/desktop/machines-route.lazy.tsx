import { createLazyRoute } from "@tanstack/react-router";
import { useShellPlaces } from "./desktop-shell.js";
import { MachinesPage } from "./machines-page.js";

function MachinesRoutePlace(): React.JSX.Element {
  const { tasks, room, phoneAccount } = useShellPlaces();

  return <MachinesPage tasks={tasks} room={room} phoneStart={phoneAccount} />;
}

export const machinesLazyRoute = createLazyRoute("/places/$workspace/machines")({
  component: MachinesRoutePlace,
});
