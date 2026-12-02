import type { UIDataTypes, UIMessagePart, UITools } from "ai";
import type { StoredUIMessage } from "./validate.js";

export const REPLAY_PROVIDER_KEY = "openai";

type StoredPart = UIMessagePart<UIDataTypes, UITools>;

declare const CLIENT_BRAND: unique symbol;

export type ClientUIMessage = StoredUIMessage & { readonly [CLIENT_BRAND]: true };

export function clientUIMessage(message: StoredUIMessage): ClientUIMessage {
  // SAFETY: the brand is nominal and carries no run-time field; the strip above is what stands behind it.
  return { ...message, parts: message.parts.map(clientPart) } as ClientUIMessage;
}

function clientPart(part: StoredPart): StoredPart {
  if (!("providerMetadata" in part) || part.providerMetadata === undefined) return part;
  const { [REPLAY_PROVIDER_KEY]: replay, ...kept } = part.providerMetadata;

  if (replay === undefined) return part;
  const cut = { ...part };

  if (Object.keys(kept).length === 0) {
    delete cut.providerMetadata;
  } else {
    cut.providerMetadata = kept;
  }

  return cut;
}
