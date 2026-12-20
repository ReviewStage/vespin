import { openProviderKey, parseKeyRing } from "@repo/database/models/provider-key-seal";
import { listProviderKeyRows, type ProviderKeyRow } from "@repo/database/models/provider-key-store";
import type { TaskStoreEffect } from "@repo/database/models/task-store";
import {
  MODEL_API_PROVIDERS,
  type ModelApiProvider,
  PROVIDER_KEY_KIND,
} from "@repo/features/provider-key-wire";
import { Effect, type Redacted, Result } from "effect";
import { type AccountKeyEnvironment, previewKeysOf } from "../../accounts/own-api-key.js";
import type { OwnKey } from "./model.js";

function openedRow(
  userId: string,
  row: ProviderKeyRow,
  ring: Redacted.Redacted | undefined,
): Redacted.Redacted | undefined {
  const parsed = ring === undefined ? undefined : parseKeyRing(ring);

  if (parsed === undefined || Result.isFailure(parsed)) return undefined;
  const owner = { userId, provider: row.provider, kind: PROVIDER_KEY_KIND.API_KEY };
  const opened = openProviderKey(parsed.success, owner, row);

  return Result.isFailure(opened) ? undefined : opened.success;
}

export function ownKeysOf(
  userId: string,
  workspaceId: string,
  preferred: ModelApiProvider,
  environment: AccountKeyEnvironment,
): TaskStoreEffect<readonly OwnKey[]> {
  return Effect.gen(function* () {
    const rows = yield* listProviderKeyRows(userId, workspaceId, PROVIDER_KEY_KIND.API_KEY);

    const order = [preferred, ...MODEL_API_PROVIDERS.filter((other) => other !== preferred)];

    const own = order.flatMap((provider) => {
      const row = rows.find((each) => each.provider === provider && each.baseUrl === null);

      const key =
        row === undefined
          ? undefined
          : openedRow(userId, row, environment.providerKeyEncryptionKeys);

      return key === undefined ? [] : [{ provider, key }];
    });

    if (own.length > 0) return own;
    const standIns = yield* previewKeysOf(userId, environment);

    return order.flatMap((provider) => {
      const key = standIns[provider];

      return key === undefined ? [] : [{ provider, key }];
    });
  });
}

export function ownKeyOf(
  userId: string,
  workspaceId: string,
  preferred: ModelApiProvider,
  environment: AccountKeyEnvironment,
): TaskStoreEffect<OwnKey | undefined> {
  return Effect.map(ownKeysOf(userId, workspaceId, preferred, environment), (keys) => keys[0]);
}
