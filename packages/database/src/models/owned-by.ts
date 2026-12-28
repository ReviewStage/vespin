import { NO_OWNER } from "@repo/features/owner-wire";
import { eq, isNull, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

export function ownedBy(column: AnyPgColumn, ownerId: string): SQL {
  return ownerId === NO_OWNER ? isNull(column) : eq(column, ownerId);
}
