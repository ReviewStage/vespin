import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { spendDictationMeter, spendVoiceMeter } from "@repo/database/models/quota";
import { user } from "@repo/database/schemas/auth";
import { getTestDB } from "@repo/database/testing";
import { ADMIN_METRICS_SCOPE } from "@repo/features/admin-wire";
import { Effect } from "effect";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { readAdminCost } from "./admin-cost-queries.js";
import { readAdminDayHostedSource } from "./admin-day-hosted-queries.js";
import { readAdminMetricsSource } from "./admin-metrics-queries.js";
import { readAdminUserSource } from "./admin-user-queries.js";

const FIRST = Date.parse("2026-12-21T23:59:00Z");
const NOW = Date.parse("2026-12-23T12:00:00Z");
const SCOPE = ADMIN_METRICS_SCOPE.ALL;
const WINDOW_DAYS = 7;

it.layer(getTestDB())("hosted usage as the admin pages read it", (it) => {
  it.effect("metered seconds and calls come back under the ISO day they were spent on", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const userId = `user-${randomUUID()}`;
      yield* db.insert(user).values({
        id: userId,
        name: "Test User",
        email: `${userId}@example.com`,
        createdAt: new Date(FIRST),
      });
      const member = yield* memberDb(userId);
      yield* spendDictationMeter(member, { seconds: 4, now: FIRST });
      yield* spendDictationMeter(member, { seconds: 5, now: NOW });
      yield* spendDictationMeter(member, { seconds: 6, now: NOW });
      yield* spendVoiceMeter({ userId, seconds: 7, now: NOW });

      const account = yield* readAdminUserSource({ userId, now: NOW });

      expect(account?.usage).toEqual({
        byDay: new Map([
          ["2026-12-21", 1],
          ["2026-12-23", 3],
        ]),
        allTime: {
          activeDays: 2,
          firstActiveDay: "2026-12-21",
          lastActiveDay: "2026-12-23",
          calls: 4,
        },
      });

      const day = yield* readAdminDayHostedSource({ day: "2026-12-23", scope: SCOPE });
      expect(day.totals).toEqual({ accounts: 1, calls: 3 });

      const metrics = yield* readAdminMetricsSource({
        now: NOW,
        scope: SCOPE,
        windowDays: WINDOW_DAYS,
      });

      expect(metrics.retention.activeByCohortWeek).toEqual(
        new Map([["2026-12-21", new Map([["2026-12-21", 1]])]]),
      );

      const cost = yield* readAdminCost({
        now: NOW,
        scope: SCOPE,
        windowDays: WINDOW_DAYS,
      }).pipe(Effect.provide(modelCatalogOf([])));

      const spentOn = cost.daily.filter((point) => point.dictation > 0).map((point) => point.day);
      expect(spentOn).toEqual(["2026-12-21", "2026-12-23"]);
    }),
  );
});
