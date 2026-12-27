import { providerKeysAnswerSchema } from "@repo/features/provider-key-wire";
import { Schema } from "effect";
import type { AccountWorkspaceKey } from "./account-workspace.js";
import type { AppProviderKeyList } from "./app-state.js";
import { type HeldKeeping, type HeldKeptStore, keptNested } from "./held-kept.js";

const KEPT_WORKSPACES_EACH = 8;

const keptKeysSchema = Schema.Struct({
  keys: providerKeysAnswerSchema.fields.keys,
  workspaceKeys: providerKeysAnswerSchema.fields.workspaceKeys,
  subscriptions: providerKeysAnswerSchema.fields.subscriptions,
  availableConnections: providerKeysAnswerSchema.fields.availableConnections,
  otherWorkspaces: providerKeysAnswerSchema.fields.otherWorkspaces,
});

export function keptProviderKeys(
  held: HeldKeptStore | undefined,
): HeldKeeping<AccountWorkspaceKey, AppProviderKeyList> {
  return keptNested(held, {
    read: "providerKeysByWorkspace",
    version: 1,
    entries: 1,
    each: KEPT_WORKSPACES_EACH,
    outerOf: ({ userId }: AccountWorkspaceKey) => userId,
    innerOf: ({ workspaceId }: AccountWorkspaceKey) => workspaceId,
    schema: keptKeysSchema,
  });
}
