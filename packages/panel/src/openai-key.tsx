import { type ProviderKeySummary, savesOpenAiKey } from "@repo/features/provider-key-wire";
import { useQuery } from "@tanstack/react-query";
import { createContext, type ReactNode, useMemo } from "react";
import { usePreferencesWorkspace } from "./account-choices.js";
import { providerKeysQuery } from "./live-reads.js";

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
  const { data: rows } = useQuery(providerKeysQuery(account, usePreferencesWorkspace()));
  const key = useMemo(() => (rows === undefined ? OPENAI_KEY.UNKNOWN : keyOf(rows.keys)), [rows]);

  return <OpenAiKeyContext value={key}>{children}</OpenAiKeyContext>;
}
