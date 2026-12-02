/**
 * manager-greeting.ts -- the words a Manager's conversation opens on, which the panel draws as the Manager's and its instructions repeat to it.
 *
 * A Manager starts quietly: making one opens no turn and sends no line, so
 * its conversation would open empty. The panel draws this greeting at its
 * top as the Manager's first message, though no one sent it and nothing
 * stores it, and the Manager's instructions quote it, so the Manager knows
 * what it seems to have said. Both read it here, so the two never drift. A
 * member's Chief of Staff greets as their own, and offers to read the
 * repository and suggest the workspace's Managers.
 */

import { MANAGER_ROLE, type ManagerRole } from "./agent-wire.js";

/** What a Manager greets with, by its name, without one where it has none, and as a member's Chief of Staff where that is its role. */
export function managerGreeting(name: string | null, role?: ManagerRole | null): string {
  if (role === MANAGER_ROLE.CHIEF_OF_STAFF) {
    return "Hi, I'm your Chief of Staff, here for you alone: no one else in the workspace sees this chat. Tell me what you want handled and I'll take it on, or hand it to the right Manager. Want me to read your repository and suggest a few Managers to run your team's work?";
  }

  const who = name === null ? "your Manager" : `${name}, a Manager`;

  return `Hi, I'm ${who}. Tell me what you want handled and I'll turn it into tasks, start agents on them, keep track of their pull requests, and come back to you only when something needs your call. What should I take on first?`;
}
