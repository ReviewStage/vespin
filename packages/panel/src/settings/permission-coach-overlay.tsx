import { PermissionCoachLayer } from "@repo/ui";

import { selectPermissionCoach, useAppStateSlice } from "../use-app-state.js";

export function PermissionCoachOverlay(): React.JSX.Element | null {
  const coach = useAppStateSlice(selectPermissionCoach);

  if (coach === undefined || coach === null) return null;

  return <PermissionCoachLayer {...coach} />;
}
