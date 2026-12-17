import type { Agent } from "@repo/database/models/agent-store";
import type { Automation } from "@repo/database/models/automation-store";
import { MANAGER_ROLE } from "@repo/features/agent-wire";

export const CHECK_IN_NAME = "Weekday check-in";

export function isChiefOfStaffCheckIn(
  automation: Pick<Automation, "name">,
  target: Pick<Agent, "managerRole">,
): boolean {
  return target.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF && automation.name === CHECK_IN_NAME;
}
