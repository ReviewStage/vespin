import type { Agent } from "@repo/database/models/agent-store";
import type { Automation } from "@repo/database/models/automation-store";
import { AGENT_TOOL, RETIRED_TOOL } from "@repo/features/agent-tools";
import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { BUILT_IN_AUTOMATION } from "@repo/features/automation-presets";
import { APP_SETTING_SCHEMA, WORKING_STYLE, WORKING_STYLE_LABEL } from "@repo/settings";
import { Duration } from "effect";

export const CHECK_IN_NAME = "Weekday check-in";

export const CHECK_IN_IDLE_AFTER = Duration.days(7);

const WORKING_STYLE_KEY = APP_SETTING_SCHEMA.workingStyle.field;

export const CHECK_IN_RANK_LINE = `Then, if their open asks changed since your last ranking, rank their Inbox: read them with \`${AGENT_TOOL.LIST_OPEN_ASKS}\` and pass the whole order with \`${RETIRED_TOOL.RANK_INBOX}\`.`;

export const CHECK_IN_LEARNING_LINES = [
  `Review their working style (\`${AGENT_TOOL.SETTINGS}({ action: "get", key: "${WORKING_STYLE_KEY}" })\`) against answered Approve asks and merged or reverted pull requests from the last two weeks (using your existing tools, such as \`${AGENT_TOOL.LIST_THREADS}\`, \`${AGENT_TOOL.SEARCH_CHAT}\`, and \`${AGENT_TOOL.LIST_TASKS}\`):`,
  `- Tighten on your own: if a pull request that merged on green was reverted, or the member asked for a fix to something that merged on green, step back one level immediately with \`${AGENT_TOOL.SETTINGS}({ action: "set", key: "${WORKING_STYLE_KEY}", value: ... })\` (\`${WORKING_STYLE.AUTONOMOUS}\` → \`${WORKING_STYLE.BALANCED}\`, or \`${WORKING_STYLE.BALANCED}\` → \`${WORKING_STYLE.CHECK_WITH_ME}\`; it applies at once with an Undo card) and say so in one line.`,
  `- Loosen by confirm card: at ${WORKING_STYLE_LABEL[WORKING_STYLE.CHECK_WITH_ME]} after the last 6 invisible pull requests were approved without changes, offer one confirm card to move to ${WORKING_STYLE_LABEL[WORKING_STYLE.BALANCED]} (\`value: "${WORKING_STYLE.BALANCED}"\`, "merge those on green from now on?"); at ${WORKING_STYLE_LABEL[WORKING_STYLE.BALANCED]} after 6 small visible fixes were approved without changes, offer one confirm card to move to ${WORKING_STYLE_LABEL[WORKING_STYLE.AUTONOMOUS]} (\`value: "${WORKING_STYLE.AUTONOMOUS}"\`). Offer each step once; if dismissed, wait 30 days before offering again (track with \`${AGENT_TOOL.SEARCH_MEMORY}\` and \`${AGENT_TOOL.SAVE_MEMORY}\`).`,
] as const;

export const CHECK_IN_PRESET = BUILT_IN_AUTOMATION.CHIEF_OF_STAFF_CHECK_IN;

export function isChiefOfStaffCheckIn(
  automation: Pick<Automation, "preset">,
  target: Pick<Agent, "managerRole">,
): boolean {
  return (
    target.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF && automation.preset === CHECK_IN_PRESET
  );
}
