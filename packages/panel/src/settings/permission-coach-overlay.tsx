import { PermissionCoachLayer } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { appStateQuery, selectPermissionCoach } from "../use-app-state.js";
import { usePermissionArt } from "./permission-art.js";

export function PermissionCoachOverlay(): React.JSX.Element | null {
  const coach = useQuery({ ...appStateQuery, select: selectPermissionCoach }).data;
  const art = usePermissionArt();

  if (coach === undefined || coach === null) return null;

  return <PermissionCoachLayer {...coach} appIcon={art.appIcon} />;
}
