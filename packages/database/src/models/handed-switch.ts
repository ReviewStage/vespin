import type { WireValue } from "@repo/wire";
import { type SQL, sql } from "drizzle-orm";
import { conversations } from "../schemas/storage.js";

export const HANDED_SWITCH_KEY = {
  PENDING: "pendingSwitch",
  BEFORE: "switchedBefore",
} as const;

const standingSwitchKeys = sql`(select jsonb_object_agg(kept.key, kept.value) from jsonb_each(case when jsonb_typeof(${conversations.nativeHanded}) = 'object' then ${conversations.nativeHanded} else '{}'::jsonb end) as kept where kept.key in (${HANDED_SWITCH_KEY.PENDING}::text, ${HANDED_SWITCH_KEY.BEFORE}::text))`;

export function keptSwitchKeys(handed: WireValue): SQL {
  return sql`${JSON.stringify(handed)}::jsonb || coalesce(${standingSwitchKeys}, '{}'::jsonb)`;
}

export const switchKeysAlone: SQL = standingSwitchKeys;

export const switchPendingSql: SQL<boolean> = sql<boolean>`coalesce((${conversations.nativeHanded} -> ${HANDED_SWITCH_KEY.PENDING}::text) is not null, false)`;

export const pendingSwitchSql: SQL<unknown> = sql`${conversations.nativeHanded} -> ${HANDED_SWITCH_KEY.PENDING}::text`;
