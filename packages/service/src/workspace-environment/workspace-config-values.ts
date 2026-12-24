import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import type { KeyRing } from "@repo/database/models/provider-key-seal";
import {
  type OpenedConfig,
  openWorkspaceConfigsFor,
} from "@repo/database/models/workspace-environment-store";
import { Effect } from "effect";
import { type HostedRefusal, hostedStoreOrUnavailable } from "../http/http-effect.js";

export const workspaceConfigValues = Effect.fn("web/workspaceConfigValues")(function* (
  ring: KeyRing | undefined,
  db: MemberDatabase,
  workspaceId: string,
): Effect.fn.Return<readonly OpenedConfig[], HostedRefusal, DatabaseServices> {
  if (ring === undefined) return [];

  return yield* hostedStoreOrUnavailable(openWorkspaceConfigsFor(ring, db, workspaceId));
});
