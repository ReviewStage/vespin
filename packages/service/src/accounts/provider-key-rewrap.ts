import type { DatabaseServices } from "@repo/database/core/query";
import {
  listEveryGitHubTokenRow,
  rewrapGitHubTokenRow,
} from "@repo/database/models/github-token-store";
import {
  type KeyRing,
  parseKeyRing,
  rewrapGitHubToken,
  rewrapProviderKey,
  rewrapWorkspaceProviderKey,
} from "@repo/database/models/provider-key-seal";
import {
  listEveryProviderKeyRow,
  rewrapProviderKeyRow,
} from "@repo/database/models/provider-key-store";
import type { TaskStoreEffect } from "@repo/database/models/task-store";
import { Effect, type Redacted, Result } from "effect";
import { errorResponse, HOSTED_API_ERROR, HOSTED_HTTP_STATUS, jsonResponse } from "../http/http.js";
import { cronCall } from "../maintenance/cron-call.js";
import { CRON_JOB } from "../maintenance/maintenance-bounds.js";

export interface ProviderKeyRewrap {
  readonly moved: number;
  readonly current: number;
  readonly changed: number;
  readonly unreadable: number;
}

export interface ProviderKeyRewrapOptions {
  readonly request: Request;
  readonly cronSecret: Redacted.Redacted | undefined;
  readonly keys: Redacted.Redacted | undefined;
}

function rewrapProviderKeys(ring: KeyRing): TaskStoreEffect<ProviderKeyRewrap> {
  return Effect.gen(function* () {
    const counts = { moved: 0, current: 0, changed: 0, unreadable: 0 };

    for (const row of yield* listEveryProviderKeyRow()) {
      if (row.keyVersion === ring.current) {
        counts.current += 1;
        continue;
      }

      const rewrapped =
        row.userId === null
          ? rewrapWorkspaceProviderKey(
              ring,
              { organizationId: row.organizationId, provider: row.provider },
              row,
            )
          : rewrapProviderKey(
              ring,
              { userId: row.userId, provider: row.provider, kind: row.kind },
              row,
            );

      if (Result.isFailure(rewrapped)) {
        counts.unreadable += 1;
        continue;
      }

      if (yield* rewrapProviderKeyRow(row, rewrapped.success)) counts.moved += 1;
      else counts.changed += 1;
    }

    for (const row of yield* listEveryGitHubTokenRow()) {
      if (row.keyVersion === ring.current) {
        counts.current += 1;
        continue;
      }

      const rewrapped = rewrapGitHubToken(ring, row.userId, row);

      if (Result.isFailure(rewrapped)) {
        counts.unreadable += 1;
        continue;
      }

      if (yield* rewrapGitHubTokenRow(row, rewrapped.success)) counts.moved += 1;
      else counts.changed += 1;
    }

    return counts;
  });
}

export const handleProviderKeyRewrap = /* @__PURE__ */ Effect.fn("web/handleProviderKeyRewrap")(
  function* (
    options: ProviderKeyRewrapOptions,
  ): Effect.fn.Return<Response, unknown, DatabaseServices> {
    const { request } = options;

    return yield* cronCall(
      request,
      "POST",
      options.cronSecret,
      CRON_JOB.PROVIDER_KEYS_REWRAP,
      Effect.gen(function* () {
        const ring = parseKeyRing(options.keys);

        if (Result.isFailure(ring)) {
          return errorResponse(
            HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
            HOSTED_API_ERROR.UNAVAILABLE,
          );
        }

        const counts = yield* rewrapProviderKeys(ring.success);

        return jsonResponse(HOSTED_HTTP_STATUS.OK, { version: ring.success.current, ...counts });
      }),
    );
  },
);
