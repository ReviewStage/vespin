import type { InboxFields } from "@repo/features/inbox-digest";
import { readersItem } from "@repo/features/inbox-list-model";
import type { InboxSetupAsk } from "@repo/features/inbox-wire";
import { SKILL_SETUP_KEY } from "@repo/features/installed-skill-wire";
import { managesAs } from "@repo/features/workspace-role";
import { WORKSPACE_SETUP_KEY } from "@repo/features/workspace-setup-wire";
import { WORKSPACE_ROLE, type WorkspaceRole } from "@repo/features/workspace-wire";
import { tieredSettingOf } from "./setting-tiers.js";
import type { ManagingRole } from "./settings-anchors.js";

type SetupChange = Pick<InboxSetupAsk, "key" | "change">;

const ADMIN_KEYS: ReadonlySet<string> = new Set([
  SKILL_SETUP_KEY.INSTALL_WORKSPACE,
  WORKSPACE_SETUP_KEY.MEMBER_REMOVE,
  WORKSPACE_SETUP_KEY.INVITE,
  WORKSPACE_SETUP_KEY.INVITATION_CANCEL,
  WORKSPACE_SETUP_KEY.SENTRY_DISCONNECT,
  WORKSPACE_SETUP_KEY.VARIABLE_DELETE,
]);

function ownersAlone({ key, change }: SetupChange): boolean {
  switch (key) {
    case WORKSPACE_SETUP_KEY.MEMBER_ROLE:
      return true;
    case WORKSPACE_SETUP_KEY.MEMBER_REMOVE:
      return change?.from === WORKSPACE_ROLE.ADMIN;
    case WORKSPACE_SETUP_KEY.INVITE:
      return change?.to === WORKSPACE_ROLE.ADMIN;
    default:
      return false;
  }
}

export function setupRoleOf(ask: SetupChange): ManagingRole | undefined {
  if (ownersAlone(ask)) return WORKSPACE_ROLE.OWNER;

  return ADMIN_KEYS.has(ask.key) ? WORKSPACE_ROLE.ADMIN : tieredSettingOf(ask.key)?.role;
}

export function pressesSetup(
  item: InboxFields,
  ask: SetupChange,
  reader: { readonly userId: string | undefined; readonly role: WorkspaceRole | undefined },
): boolean {
  if (readersItem(item, reader.userId)) return true;
  const needed = setupRoleOf(ask);

  if (needed === undefined || reader.role === undefined) return false;

  return needed === WORKSPACE_ROLE.OWNER ? reader.role === needed : managesAs(reader.role);
}
