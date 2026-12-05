import { PermissionCoachLayer } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { appStateQuery, selectPermissionCoach } from "../use-app-state.js";

export function PermissionCoachOverlay(): React.JSX.Element | null {
  const coach = useQuery({ ...appStateQuery, select: selectPermissionCoach }).data;

  if (coach === undefined || coach === null) return null;

  return <PermissionCoachLayer {...coach} />;
}
