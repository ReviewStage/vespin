import { Schema } from "effect";
import { FIRST_PARTY_OAUTH_CLIENT_ID } from "./oauth-client-ids.js";

export const writeViaSchema = Schema.Struct({
  clientId: Schema.String,
  name: Schema.optionalKey(Schema.String),
});

export type WriteVia = typeof writeViaSchema.Type;

export const writeViaRowFields = {
  viaClientId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  viaName: Schema.optionalKey(Schema.NullOr(Schema.String)),
};

export interface WriteViaRow {
  readonly viaClientId?: string | null;
  readonly viaName?: string | null;
}

export function writeViaOf(row: WriteViaRow): WriteVia | undefined {
  const clientId = row.viaClientId ?? null;

  if (clientId === null) return undefined;
  const name = row.viaName ?? null;

  return name === null ? { clientId } : { clientId, name };
}

export function withVia<T extends object>(
  value: T,
  row: WriteViaRow,
): T & { readonly via?: WriteVia } {
  const via = writeViaOf(row);

  return via === undefined ? value : { ...value, via };
}

export const WRITE_VIA_WORDS = {
  VIA: "via",
  CLI: "CLI",
  UNNAMED: "an app",
} as const;

export function writeViaApp(via: WriteVia): string {
  if (via.clientId === FIRST_PARTY_OAUTH_CLIENT_ID.CLI) return WRITE_VIA_WORDS.CLI;
  const name = via.name?.trim() ?? "";

  return name === "" ? WRITE_VIA_WORDS.UNNAMED : name;
}

export function writeViaWords(via: WriteVia | undefined): string {
  return via === undefined ? "" : ` ${WRITE_VIA_WORDS.VIA} ${writeViaApp(via)}`;
}
