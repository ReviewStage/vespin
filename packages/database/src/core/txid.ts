import { sql } from "drizzle-orm";
import { Schema } from "effect";

export const CURRENT_TXID = sql<string>`pg_current_xact_id()::text`;

export const TXID_RETURNING = { txid: CURRENT_TXID };

export const TxidRowSchema = Schema.Struct({ txid: Schema.String });
