/**
 * handed-switch.ts -- the two keys a switch of a coding agent to another provider's harness keeps on its conversation's `native_handed`, which no other write of it moves.
 *
 * A switch picked while a turn runs waits on the conversation's row as
 * `pendingSwitch` until that turn ends (the service's `coder-host/switch.ts`),
 * and a switch applied leaves `switchedBefore`, the message sequence the
 * switch stood at, which no rewind or fork reaches before. Neither is a
 * column, so no migration carries them: they ride on `native_handed`, the
 * JSON a turn's message writes whole, and so each write of it keeps them as
 * they stood (`keptSwitchKeys`), and only the writes here move them. With no
 * switch ever made, neither key stands and every write of `native_handed` is
 * the value it was handed.
 */

import type { WireValue } from "@repo/wire";
import { type SQL, sql } from "drizzle-orm";
import { conversations } from "../schemas/storage.js";

/** The keys a switch keeps on `native_handed`. */
export const HANDED_SWITCH_KEY = {
  /** The switch waiting on the turn under way, as the service wrote it. */
  PENDING: "pendingSwitch",
  /** The message sequence the conversation's latest switch stood at: every message before it was another harness's. */
  BEFORE: "switchedBefore",
} as const;

/** The switch's keys as `native_handed` holds them now, as an object of only those it holds; null where it holds neither. */
const standingSwitchKeys = sql`(select jsonb_object_agg(kept.key, kept.value) from jsonb_each(case when jsonb_typeof(${conversations.nativeHanded}) = 'object' then ${conversations.nativeHanded} else '{}'::jsonb end) as kept where kept.key in (${HANDED_SWITCH_KEY.PENDING}::text, ${HANDED_SWITCH_KEY.BEFORE}::text))`;

/** `native_handed` written as `handed`, the switch's keys it held kept over whatever `handed` says of them. */
export function keptSwitchKeys(handed: WireValue): SQL {
  return sql`${JSON.stringify(handed)}::jsonb || coalesce(${standingSwitchKeys}, '{}'::jsonb)`;
}

/** `native_handed` let go of whatever a turn handed, the switch's keys alone kept; null where it held neither. */
export const switchKeysAlone: SQL = standingSwitchKeys;

/** Whether a switch waits on the conversation's turn, as a read of its row selects it beside what it reads. */
export const switchPendingSql: SQL<boolean> = sql<boolean>`coalesce((${conversations.nativeHanded} -> ${HANDED_SWITCH_KEY.PENDING}::text) is not null, false)`;

/** The switch waiting on the conversation's turn, as the service wrote it; null where none waits. */
export const pendingSwitchSql: SQL<unknown> = sql`${conversations.nativeHanded} -> ${HANDED_SWITCH_KEY.PENDING}::text`;
