import {
  type ContextWindows,
  MODEL_PROVIDER,
  type ModelProvider,
  PERSISTENT_EFFORT,
} from "@repo/features/models-wire";
import { PROVIDER_KEY_KIND, type ProviderKeyKind } from "@repo/features/provider-key-wire";

export interface ModelPricing {
  readonly inputUsd: number;
  readonly outputUsd: number;
  readonly cachedInputUsd?: number;
  readonly cacheWriteUsd?: number;
}

export interface SupportedModel {
  readonly id: string;
  readonly name: string;
  readonly provider: ModelProvider;
  readonly efforts: readonly string[];
  readonly defaultEffort?: string;
  readonly credentials: readonly ProviderKeyKind[];
  readonly contextWindow: number;
  readonly contextWindows?: ContextWindows;
  readonly pricing?: ModelPricing;
}

export interface RetiredModelPrice {
  readonly id: string;
  readonly pricing: ModelPricing;
}

const CLAUDE_CREDENTIALS = [PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN, PROVIDER_KEY_KIND.API_KEY];
const CODEX_CREDENTIALS = [PROVIDER_KEY_KIND.CHATGPT_OAUTH, PROVIDER_KEY_KIND.API_KEY];
const API_KEY_ALONE = [PROVIDER_KEY_KIND.API_KEY];
const GEMINI_CREDENTIALS = [PROVIDER_KEY_KIND.GEMINI_PLAN, PROVIDER_KEY_KIND.API_KEY];

const CLAUDE_EFFORTS = ["low", "medium", "high", "xhigh", "max"];
const CLAUDE_HAIKU_EFFORTS = ["none", ...CLAUDE_EFFORTS];
const GPT_EFFORTS = ["low", "medium", "high", "xhigh", "max"];
const GPT_NONE_EFFORTS = ["none", ...GPT_EFFORTS];
const GPT_PERSISTENT_EFFORTS = ["low", "medium", "high", "xhigh", PERSISTENT_EFFORT.EFFORT, "max"];
export const GEMINI_EFFORTS = ["low", "medium", "high", "xhigh"];
const GEMINI_THREE_EFFORTS = GEMINI_EFFORTS.slice(0, 3);

const GROK_EFFORTS = ["low", "medium", "high", "xhigh"];
const GROK_FOUR_FIVE_EFFORTS = GROK_EFFORTS.slice(0, 3);

const CLAUDE_WINDOW = 1_000_000;
const GPT_WINDOW = 1_050_000;
const GROK_WINDOW = 500_000;

const CLAUDE_HAIKU_WINDOWS: ContextWindows = {
  standardTokens: 100_000,
  longTokens: CLAUDE_WINDOW,
  longInputPriceFactor: 5,
  longOutputPriceFactor: 5,
};

const GPT_WINDOWS: ContextWindows = {
  standardTokens: 272_000,
  longTokens: GPT_WINDOW,
  longInputPriceFactor: 2,
  longOutputPriceFactor: 1.5,
};

export const SUPPORTED_MODELS: readonly SupportedModel[] = [
  {
    id: "anthropic/claude-opus-5.6",
    name: "Claude Opus 5.6",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: CLAUDE_EFFORTS,
    credentials: CLAUDE_CREDENTIALS,
    contextWindow: CLAUDE_WINDOW,
    pricing: {
      inputUsd: 0.000004,
      outputUsd: 0.00002,
      cachedInputUsd: 0.0000002,
      cacheWriteUsd: 0.000005,
    },
  },
  {
    id: "anthropic/claude-opus-5.5",
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: CLAUDE_EFFORTS,
    credentials: CLAUDE_CREDENTIALS,
    contextWindow: CLAUDE_WINDOW,
    pricing: {
      inputUsd: 0.000004,
      outputUsd: 0.00002,
      cachedInputUsd: 0.0000002,
      cacheWriteUsd: 0.000005,
    },
  },
  {
    id: "anthropic/claude-fable-5.2",
    name: "Claude Fable 5.2",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: CLAUDE_EFFORTS,
    credentials: CLAUDE_CREDENTIALS,
    contextWindow: CLAUDE_WINDOW,
    pricing: {
      inputUsd: 0.000008,
      outputUsd: 0.00004,
      cachedInputUsd: 0.0000002,
      cacheWriteUsd: 0.00001,
    },
  },
  {
    id: "anthropic/claude-fable-5.2-fast",
    name: "Claude Fable 5.2 (Fast)",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: CLAUDE_EFFORTS,
    credentials: CLAUDE_CREDENTIALS,
    contextWindow: CLAUDE_WINDOW,
    pricing: {
      inputUsd: 0.000016,
      outputUsd: 0.00008,
      cachedInputUsd: 0.0000004,
      cacheWriteUsd: 0.00002,
    },
  },
  {
    id: "anthropic/claude-sonnet-5.6",
    name: "Claude Sonnet 5.6",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: CLAUDE_EFFORTS,
    credentials: CLAUDE_CREDENTIALS,
    contextWindow: CLAUDE_WINDOW,
    pricing: {
      inputUsd: 0.000002,
      outputUsd: 0.00001,
      cachedInputUsd: 0.0000001,
      cacheWriteUsd: 0.0000025,
    },
  },
  {
    id: "anthropic/claude-haiku-5.5",
    name: "Claude Haiku 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: CLAUDE_HAIKU_EFFORTS,
    credentials: CLAUDE_CREDENTIALS,
    contextWindow: CLAUDE_WINDOW,
    contextWindows: CLAUDE_HAIKU_WINDOWS,
    pricing: {
      inputUsd: 0.0000001,
      outputUsd: 0.0000005,
      cachedInputUsd: 0.00000001,
      cacheWriteUsd: 0.000000125,
    },
  },
  {
    id: "openai/gpt-6.3-astra",
    name: "GPT-6.3 Astra",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: GPT_PERSISTENT_EFFORTS,
    defaultEffort: "low",
    credentials: CODEX_CREDENTIALS,
    contextWindow: GPT_WINDOW,
    contextWindows: GPT_WINDOWS,
    pricing: {
      inputUsd: 0.000008,
      outputUsd: 0.00004,
      cachedInputUsd: 0.0000004,
      cacheWriteUsd: 0.00001,
    },
  },
  {
    id: "openai/gpt-6.3-astra-fast",
    name: "GPT-6.3 Astra (Fast)",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: GPT_PERSISTENT_EFFORTS,
    defaultEffort: "low",
    credentials: CODEX_CREDENTIALS,
    contextWindow: GPT_WINDOW,
    contextWindows: GPT_WINDOWS,
    pricing: {
      inputUsd: 0.000016,
      outputUsd: 0.00008,
      cachedInputUsd: 0.0000008,
      cacheWriteUsd: 0.00002,
    },
  },
  {
    id: "openai/gpt-6.2-astra",
    name: "GPT-6.2 Astra",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: GPT_EFFORTS,
    defaultEffort: "low",
    credentials: CODEX_CREDENTIALS,
    contextWindow: GPT_WINDOW,
    contextWindows: GPT_WINDOWS,
    pricing: {
      inputUsd: 0.000008,
      outputUsd: 0.00004,
      cachedInputUsd: 0.0000004,
      cacheWriteUsd: 0.00001,
    },
  },
  {
    id: "openai/gpt-6.2-astra-fast",
    name: "GPT-6.2 Astra (Fast)",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: GPT_EFFORTS,
    defaultEffort: "low",
    credentials: CODEX_CREDENTIALS,
    contextWindow: GPT_WINDOW,
    contextWindows: GPT_WINDOWS,
    pricing: {
      inputUsd: 0.000016,
      outputUsd: 0.00008,
      cachedInputUsd: 0.0000008,
      cacheWriteUsd: 0.00002,
    },
  },
  {
    id: "openai/gpt-6.2-astra-ultrafast",
    name: "GPT-6.2 Astra (Ultrafast)",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: GPT_EFFORTS,
    defaultEffort: "low",
    credentials: API_KEY_ALONE,
    contextWindow: GPT_WINDOW,
    contextWindows: GPT_WINDOWS,
    pricing: { inputUsd: 0.000024, outputUsd: 0.00012, cachedInputUsd: 0.0000012 },
  },
  {
    id: "openai/gpt-6.2-sol",
    name: "GPT-6.2 Sol",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: GPT_EFFORTS,
    defaultEffort: "low",
    credentials: CODEX_CREDENTIALS,
    contextWindow: GPT_WINDOW,
    contextWindows: GPT_WINDOWS,
    pricing: {
      inputUsd: 0.000002,
      outputUsd: 0.00001,
      cachedInputUsd: 0.0000001,
      cacheWriteUsd: 0.0000025,
    },
  },
  {
    id: "openai/gpt-6.2-sol-fast",
    name: "GPT-6.2 Sol (Fast)",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: GPT_EFFORTS,
    defaultEffort: "low",
    credentials: CODEX_CREDENTIALS,
    contextWindow: GPT_WINDOW,
    contextWindows: GPT_WINDOWS,
    pricing: {
      inputUsd: 0.000004,
      outputUsd: 0.00002,
      cachedInputUsd: 0.0000002,
      cacheWriteUsd: 0.000005,
    },
  },
  {
    id: "openai/gpt-6.2-sol-ultrafast",
    name: "GPT-6.2 Sol (Ultrafast)",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: GPT_EFFORTS,
    defaultEffort: "low",
    credentials: API_KEY_ALONE,
    contextWindow: GPT_WINDOW,
    contextWindows: GPT_WINDOWS,
    pricing: { inputUsd: 0.000006, outputUsd: 0.00003, cachedInputUsd: 0.0000003 },
  },
  {
    id: "openai/gpt-6-luna",
    name: "GPT-6 Luna",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: GPT_NONE_EFFORTS,
    defaultEffort: "medium",
    credentials: CODEX_CREDENTIALS,
    contextWindow: GPT_WINDOW,
    contextWindows: GPT_WINDOWS,
    pricing: {
      inputUsd: 0.0000001,
      outputUsd: 0.0000005,
      cachedInputUsd: 0.00000001,
      cacheWriteUsd: 0.000000125,
    },
  },
  {
    id: "openai/gpt-6-luna-fast",
    name: "GPT-6 Luna (Fast)",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: GPT_NONE_EFFORTS,
    defaultEffort: "medium",
    credentials: CODEX_CREDENTIALS,
    contextWindow: GPT_WINDOW,
    contextWindows: GPT_WINDOWS,
    pricing: {
      inputUsd: 0.0000002,
      outputUsd: 0.000001,
      cachedInputUsd: 0.00000002,
      cacheWriteUsd: 0.00000025,
    },
  },
  {
    id: "openai/gpt-6.1-terra",
    name: "GPT-6.1 Terra",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: GPT_NONE_EFFORTS,
    defaultEffort: "low",
    credentials: CODEX_CREDENTIALS,
    contextWindow: GPT_WINDOW,
    contextWindows: GPT_WINDOWS,
    pricing: {
      inputUsd: 0.000001,
      outputUsd: 0.000005,
      cachedInputUsd: 0.00000005,
      cacheWriteUsd: 0.00000125,
    },
  },
  {
    id: "openai/gpt-6.1-terra-fast",
    name: "GPT-6.1 Terra (Fast)",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: GPT_NONE_EFFORTS,
    defaultEffort: "low",
    credentials: CODEX_CREDENTIALS,
    contextWindow: GPT_WINDOW,
    contextWindows: GPT_WINDOWS,
    pricing: {
      inputUsd: 0.000002,
      outputUsd: 0.00001,
      cachedInputUsd: 0.0000001,
      cacheWriteUsd: 0.0000025,
    },
  },
  {
    id: "google/gemini-4-neon",
    name: "Gemini 4 Neon",
    provider: MODEL_PROVIDER.GOOGLE,
    efforts: GEMINI_EFFORTS,
    credentials: GEMINI_CREDENTIALS,
    contextWindow: 512_000,
    pricing: {
      inputUsd: 0.000003,
      outputUsd: 0.000015,
      cachedInputUsd: 0.00000015,
    },
  },
  {
    id: "google/gemini-4-hydrogen",
    name: "Gemini 4 Hydrogen",
    provider: MODEL_PROVIDER.GOOGLE,
    efforts: GEMINI_EFFORTS,
    credentials: GEMINI_CREDENTIALS,
    contextWindow: 1_048_576,
    pricing: {
      inputUsd: 0.0000015,
      outputUsd: 0.0000075,
      cachedInputUsd: 0.000000075,
    },
  },
  {
    id: "google/gemini-4-carbon",
    name: "Gemini 4 Carbon",
    provider: MODEL_PROVIDER.GOOGLE,
    efforts: GEMINI_THREE_EFFORTS,
    credentials: GEMINI_CREDENTIALS,
    contextWindow: 1_048_576,
    pricing: {
      inputUsd: 0.000004,
      outputUsd: 0.00002,
      cachedInputUsd: 0.0000002,
    },
  },
  {
    id: "xai/grok-4.7",
    name: "Grok 4.7",
    provider: MODEL_PROVIDER.XAI,
    efforts: GROK_EFFORTS,
    credentials: API_KEY_ALONE,
    contextWindow: GROK_WINDOW,
    pricing: { inputUsd: 0.000002, outputUsd: 0.000006, cachedInputUsd: 0.0000005 },
  },
  {
    id: "xai/grok-4.6",
    name: "Grok 4.6",
    provider: MODEL_PROVIDER.XAI,
    efforts: GROK_EFFORTS,
    credentials: API_KEY_ALONE,
    contextWindow: GROK_WINDOW,
    pricing: { inputUsd: 0.000002, outputUsd: 0.000006, cachedInputUsd: 0.0000005 },
  },
  {
    id: "xai/grok-4.5",
    name: "Grok 4.5",
    provider: MODEL_PROVIDER.XAI,
    efforts: GROK_FOUR_FIVE_EFFORTS,
    credentials: API_KEY_ALONE,
    contextWindow: GROK_WINDOW,
    pricing: { inputUsd: 0.000002, outputUsd: 0.000006, cachedInputUsd: 0.0000003 },
  },
];

export const RETIRED_MODEL_PRICES: readonly RetiredModelPrice[] = [
  {
    id: "anthropic/claude-fable-5",
    pricing: {
      inputUsd: 0.00001,
      outputUsd: 0.00005,
      cachedInputUsd: 0.000001,
      cacheWriteUsd: 0.0000125,
    },
  },
  {
    id: "anthropic/claude-fable-5.1",
    pricing: {
      inputUsd: 0.00001,
      outputUsd: 0.00005,
      cachedInputUsd: 0.00000025,
      cacheWriteUsd: 0.0000125,
    },
  },
  {
    id: "anthropic/claude-haiku-4.5",
    pricing: {
      inputUsd: 0.000001,
      outputUsd: 0.000005,
      cachedInputUsd: 0.0000001,
      cacheWriteUsd: 0.00000125,
    },
  },
  {
    id: "anthropic/claude-opus-4.5",
    pricing: {
      inputUsd: 0.000005,
      outputUsd: 0.000025,
      cachedInputUsd: 0.0000005,
      cacheWriteUsd: 0.00000625,
    },
  },
  {
    id: "anthropic/claude-opus-4.6",
    pricing: {
      inputUsd: 0.000005,
      outputUsd: 0.000025,
      cachedInputUsd: 0.0000005,
      cacheWriteUsd: 0.00000625,
    },
  },
  {
    id: "anthropic/claude-opus-4.7",
    pricing: {
      inputUsd: 0.000005,
      outputUsd: 0.000025,
      cachedInputUsd: 0.0000005,
      cacheWriteUsd: 0.00000625,
    },
  },
  {
    id: "anthropic/claude-opus-4.8",
    pricing: {
      inputUsd: 0.000005,
      outputUsd: 0.000025,
      cachedInputUsd: 0.0000005,
      cacheWriteUsd: 0.00000625,
    },
  },
  {
    id: "anthropic/claude-opus-4.8-fast",
    pricing: {
      inputUsd: 0.00001,
      outputUsd: 0.00005,
      cachedInputUsd: 0.000001,
      cacheWriteUsd: 0.0000125,
    },
  },
  {
    id: "anthropic/claude-opus-5",
    pricing: {
      inputUsd: 0.000005,
      outputUsd: 0.000025,
      cachedInputUsd: 0.0000005,
      cacheWriteUsd: 0.00000625,
    },
  },
  {
    id: "anthropic/claude-opus-5-fast",
    pricing: {
      inputUsd: 0.00001,
      outputUsd: 0.00005,
      cachedInputUsd: 0.000001,
      cacheWriteUsd: 0.0000125,
    },
  },
  {
    id: "anthropic/claude-opus-5.5-fast",
    pricing: {
      inputUsd: 0.000008,
      outputUsd: 0.00004,
      cachedInputUsd: 0.0000004,
      cacheWriteUsd: 0.00001,
    },
  },
  {
    id: "anthropic/claude-sonnet-4.5",
    pricing: {
      inputUsd: 0.000003,
      outputUsd: 0.000015,
      cachedInputUsd: 0.0000003,
      cacheWriteUsd: 0.00000375,
    },
  },
  {
    id: "anthropic/claude-sonnet-4.6",
    pricing: {
      inputUsd: 0.000003,
      outputUsd: 0.000015,
      cachedInputUsd: 0.0000003,
      cacheWriteUsd: 0.00000375,
    },
  },
  {
    id: "anthropic/claude-sonnet-5",
    pricing: {
      inputUsd: 0.000002,
      outputUsd: 0.00001,
      cachedInputUsd: 0.0000002,
      cacheWriteUsd: 0.0000025,
    },
  },
  {
    id: "anthropic/claude-sonnet-5.5",
    pricing: {
      inputUsd: 0.000002,
      outputUsd: 0.00001,
      cachedInputUsd: 0.0000001,
      cacheWriteUsd: 0.0000025,
    },
  },
  {
    id: "openai/gpt-5",
    pricing: { inputUsd: 0.00000125, outputUsd: 0.00001, cachedInputUsd: 0.000000125 },
  },
  {
    id: "openai/gpt-5-fast",
    pricing: { inputUsd: 0.0000025, outputUsd: 0.00002, cachedInputUsd: 0.00000025 },
  },
  {
    id: "openai/gpt-5-codex",
    pricing: { inputUsd: 0.00000125, outputUsd: 0.00001, cachedInputUsd: 0.00000013 },
  },
  {
    id: "openai/gpt-5-mini",
    pricing: { inputUsd: 0.00000025, outputUsd: 0.000002, cachedInputUsd: 0.000000025 },
  },
  {
    id: "openai/gpt-5-mini-fast",
    pricing: { inputUsd: 0.00000045, outputUsd: 0.0000036, cachedInputUsd: 0.000000045 },
  },
  {
    id: "openai/gpt-5-nano",
    pricing: { inputUsd: 0.00000005, outputUsd: 0.0000004, cachedInputUsd: 0.000000005 },
  },
  { id: "openai/gpt-5-pro", pricing: { inputUsd: 0.000015, outputUsd: 0.00012 } },
  {
    id: "openai/gpt-5.1-codex",
    pricing: { inputUsd: 0.00000125, outputUsd: 0.00001, cachedInputUsd: 0.00000013 },
  },
  {
    id: "openai/gpt-5.1-codex-max",
    pricing: { inputUsd: 0.00000125, outputUsd: 0.00001, cachedInputUsd: 0.000000125 },
  },
  {
    id: "openai/gpt-5.1-codex-mini",
    pricing: { inputUsd: 0.00000025, outputUsd: 0.000002, cachedInputUsd: 0.00000003 },
  },
  {
    id: "openai/gpt-5.1-thinking",
    pricing: { inputUsd: 0.00000125, outputUsd: 0.00001, cachedInputUsd: 0.000000125 },
  },
  {
    id: "openai/gpt-5.1-thinking-fast",
    pricing: { inputUsd: 0.0000025, outputUsd: 0.00002, cachedInputUsd: 0.00000025 },
  },
  {
    id: "openai/gpt-5.2",
    pricing: { inputUsd: 0.00000175, outputUsd: 0.000014, cachedInputUsd: 0.000000175 },
  },
  {
    id: "openai/gpt-5.2-fast",
    pricing: { inputUsd: 0.0000035, outputUsd: 0.000028, cachedInputUsd: 0.00000035 },
  },
  {
    id: "openai/gpt-5.2-codex",
    pricing: { inputUsd: 0.00000175, outputUsd: 0.000014, cachedInputUsd: 0.000000175 },
  },
  { id: "openai/gpt-5.2-pro", pricing: { inputUsd: 0.000021, outputUsd: 0.000168 } },
  {
    id: "openai/gpt-5.3-codex",
    pricing: { inputUsd: 0.00000175, outputUsd: 0.000014, cachedInputUsd: 0.000000175 },
  },
  {
    id: "openai/gpt-5.3-codex-fast",
    pricing: { inputUsd: 0.0000035, outputUsd: 0.000028, cachedInputUsd: 0.00000035 },
  },
  {
    id: "openai/gpt-5.4",
    pricing: { inputUsd: 0.0000025, outputUsd: 0.000015, cachedInputUsd: 0.00000025 },
  },
  {
    id: "openai/gpt-5.4-fast",
    pricing: { inputUsd: 0.000005, outputUsd: 0.00003, cachedInputUsd: 0.0000005 },
  },
  {
    id: "openai/gpt-5.4-mini",
    pricing: { inputUsd: 0.00000075, outputUsd: 0.0000045, cachedInputUsd: 0.000000075 },
  },
  {
    id: "openai/gpt-5.4-mini-fast",
    pricing: { inputUsd: 0.0000015, outputUsd: 0.000009, cachedInputUsd: 0.00000015 },
  },
  {
    id: "openai/gpt-5.4-nano",
    pricing: { inputUsd: 0.0000002, outputUsd: 0.00000125, cachedInputUsd: 0.00000002 },
  },
  { id: "openai/gpt-5.4-pro", pricing: { inputUsd: 0.00003, outputUsd: 0.00018 } },
  {
    id: "openai/gpt-5.5",
    pricing: { inputUsd: 0.000005, outputUsd: 0.00003, cachedInputUsd: 0.0000005 },
  },
  {
    id: "openai/gpt-5.5-fast",
    pricing: { inputUsd: 0.0000125, outputUsd: 0.000075, cachedInputUsd: 0.00000125 },
  },
  { id: "openai/gpt-5.5-pro", pricing: { inputUsd: 0.00003, outputUsd: 0.00018 } },
  {
    id: "openai/gpt-5.6-luna",
    pricing: {
      inputUsd: 0.0000002,
      outputUsd: 0.0000012,
      cachedInputUsd: 0.00000002,
      cacheWriteUsd: 0.00000025,
    },
  },
  {
    id: "openai/gpt-5.6-luna-fast",
    pricing: {
      inputUsd: 0.0000004,
      outputUsd: 0.0000024,
      cachedInputUsd: 0.00000004,
      cacheWriteUsd: 0.0000005,
    },
  },
  {
    id: "openai/gpt-5.6-sol",
    pricing: {
      inputUsd: 0.000004,
      outputUsd: 0.00002,
      cachedInputUsd: 0.0000004,
      cacheWriteUsd: 0.000005,
    },
  },
  {
    id: "openai/gpt-5.6-sol-fast",
    pricing: {
      inputUsd: 0.000008,
      outputUsd: 0.00004,
      cachedInputUsd: 0.0000008,
      cacheWriteUsd: 0.00001,
    },
  },
  {
    id: "openai/gpt-5.6-terra",
    pricing: {
      inputUsd: 0.000002,
      outputUsd: 0.000012,
      cachedInputUsd: 0.0000002,
      cacheWriteUsd: 0.0000025,
    },
  },
  {
    id: "openai/gpt-5.6-terra-fast",
    pricing: {
      inputUsd: 0.000004,
      outputUsd: 0.000024,
      cachedInputUsd: 0.0000004,
      cacheWriteUsd: 0.000005,
    },
  },
  {
    id: "openai/gpt-6-astra",
    pricing: {
      inputUsd: 0.00001,
      outputUsd: 0.00005,
      cachedInputUsd: 0.000001,
      cacheWriteUsd: 0.0000125,
    },
  },
  {
    id: "openai/gpt-6-astra-ultrafast",
    pricing: { inputUsd: 0.00006, outputUsd: 0.0003, cachedInputUsd: 0.000006 },
  },
  {
    id: "openai/gpt-6-astra-fast",
    pricing: {
      inputUsd: 0.00002,
      outputUsd: 0.0001,
      cachedInputUsd: 0.000002,
      cacheWriteUsd: 0.000025,
    },
  },
  {
    id: "openai/gpt-6-sol",
    pricing: {
      inputUsd: 0.000002,
      outputUsd: 0.00001,
      cachedInputUsd: 0.0000002,
      cacheWriteUsd: 0.0000025,
    },
  },
  {
    id: "openai/gpt-6-sol-fast",
    pricing: {
      inputUsd: 0.000004,
      outputUsd: 0.00002,
      cachedInputUsd: 0.0000004,
      cacheWriteUsd: 0.000005,
    },
  },
  {
    id: "openai/gpt-6.1-sol",
    pricing: {
      inputUsd: 0.000002,
      outputUsd: 0.00001,
      cachedInputUsd: 0.0000001,
      cacheWriteUsd: 0.0000025,
    },
  },
  {
    id: "openai/gpt-6.1-sol-ultrafast",
    pricing: { inputUsd: 0.000012, outputUsd: 0.00006, cachedInputUsd: 0.0000006 },
  },
  {
    id: "openai/gpt-6.1-sol-fast",
    pricing: {
      inputUsd: 0.000004,
      outputUsd: 0.00002,
      cachedInputUsd: 0.0000002,
      cacheWriteUsd: 0.000005,
    },
  },
  {
    id: "openai/gpt-oss-120b",
    pricing: { inputUsd: 0.0000001, outputUsd: 0.0000005, cachedInputUsd: 0.0000001 },
  },
  { id: "openai/gpt-oss-20b", pricing: { inputUsd: 0.00000003, outputUsd: 0.00000014 } },
  { id: "openai/gpt-oss-safeguard-120b", pricing: { inputUsd: 0.00000015, outputUsd: 0.0000006 } },
  { id: "openai/gpt-oss-safeguard-20b", pricing: { inputUsd: 0.00000007, outputUsd: 0.0000002 } },
  {
    id: "openai/o1",
    pricing: { inputUsd: 0.000015, outputUsd: 0.00006, cachedInputUsd: 0.0000075 },
  },
  {
    id: "openai/o3",
    pricing: { inputUsd: 0.000002, outputUsd: 0.000008, cachedInputUsd: 0.0000005 },
  },
  {
    id: "openai/o3-fast",
    pricing: { inputUsd: 0.0000035, outputUsd: 0.000014, cachedInputUsd: 0.000000875 },
  },
  {
    id: "openai/o3-mini",
    pricing: { inputUsd: 0.0000011, outputUsd: 0.0000044, cachedInputUsd: 0.00000055 },
  },
  { id: "openai/o3-pro", pricing: { inputUsd: 0.00002, outputUsd: 0.00008 } },
  {
    id: "openai/o4-mini",
    pricing: { inputUsd: 0.0000011, outputUsd: 0.0000044, cachedInputUsd: 0.000000275 },
  },
];
