import { selectPermissionCoach, useAppStateSlice } from "../use-app-state.js";
import { PermissionCoachLayer } from "./permission-coach.js";

export function PermissionCoachOverlay(): React.JSX.Element | null {
  const coach = useAppStateSlice(selectPermissionCoach);

  if (coach === undefined || coach === null) return null;

  return <PermissionCoachLayer {...coach} />;
}
