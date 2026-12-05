import {
  PROVIDER_KEY_PROVIDER,
  type ProviderKeySummary,
  savesOpenAiKey,
} from "@repo/features/provider-key-wire";
import { agentKeyLink } from "@repo/settings/settings-views";
import { useQuery } from "@tanstack/react-query";
import { createContext, type ReactNode, useCallback, useContext, useMemo } from "react";
import { providerKeysQuery } from "./live-reads.js";
import { useOpenSettings } from "./open-settings.js";

const OPENAI_KEY = {
  UNKNOWN: "unknown",
  SAVED: "saved",
  MISSING: "missing",
} as const;

type OpenAiKey = (typeof OPENAI_KEY)[keyof typeof OPENAI_KEY];

const OpenAiKeyContext = createContext<OpenAiKey>(OPENAI_KEY.UNKNOWN);

function keyOf(keys: readonly ProviderKeySummary[]): OpenAiKey {
  return savesOpenAiKey(keys) ? OPENAI_KEY.SAVED : OPENAI_KEY.MISSING;
}

export function OpenAiKeyProvider({
  account,
  children,
}: {
  account: string | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const { data: rows } = useQuery(providerKeysQuery(account));
  const key = useMemo(() => (rows === undefined ? OPENAI_KEY.UNKNOWN : keyOf(rows.keys)), [rows]);

  return <OpenAiKeyContext value={key}>{children}</OpenAiKeyContext>;
}

export function useOpenAiKeyMissing(): boolean {
  return useContext(OpenAiKeyContext) === OPENAI_KEY.MISSING;
}

export function useOpenApiKeys(): () => void {
  const openSettings = useOpenSettings();

  return useCallback(
    () => openSettings(agentKeyLink(PROVIDER_KEY_PROVIDER.OPENAI)),
    [openSettings],
  );
}
