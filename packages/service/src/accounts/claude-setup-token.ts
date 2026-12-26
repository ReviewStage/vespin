import { sealProviderKey } from "@repo/database/models/provider-key-seal";
import { listProviderKeyRows, saveProviderKey } from "@repo/database/models/provider-key-store";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { Effect, type Redacted } from "effect";
import { logStoreFailure } from "../http/store-failure.js";
import { providerKeyHint } from "../providers/provider-key-check.js";
import { refreshStalePlanUsage } from "./plan-usage-refresh.js";
import type { PlanSave } from "./sandbox-plan-login.js";

const CLAUDE = {
  provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
  kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
} as const;

export const saveClaudeSetupToken = ({
  token,
  ring,
  ...save
}: Omit<PlanSave, "placement"> & {
  readonly token: Redacted.Redacted<string>;
  readonly placement: Partial<PlanSave["placement"]>;
}) =>
  saveProviderKey({
    ...save,
    ...CLAUDE,
    sealed: sealProviderKey(ring, { userId: save.userId, ...CLAUDE }, token),
    hint: providerKeyHint(token),
    fastAccess: null,
  });

export const claudeUsagePrefetched = (
  userId: string,
  workspaceId: string,
  subscriptionId: string,
) =>
  listProviderKeyRows(userId, workspaceId, CLAUDE.kind).pipe(
    Effect.flatMap((plans) =>
      refreshStalePlanUsage(
        userId,
        plans.filter((row) => row.id === subscriptionId),
      ),
    ),
    Effect.catch(logStoreFailure),
    Effect.asVoid,
  );
