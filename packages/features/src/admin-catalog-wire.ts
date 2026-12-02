export const ADMIN_TOOL_LOADING = {
  FIRST_TURN: "first-turn",
  SEARCH: "search",
} as const;

export type AdminToolLoading = (typeof ADMIN_TOOL_LOADING)[keyof typeof ADMIN_TOOL_LOADING];

export const ADMIN_LIMIT_UNIT = {
  DURATION_MS: "duration-ms",
  COUNT: "count",
} as const;

type AdminLimitUnit = (typeof ADMIN_LIMIT_UNIT)[keyof typeof ADMIN_LIMIT_UNIT];

export const ADMIN_TURN_PIPELINE = {
  VERCEL_QUEUES: "vercel-queues",
  IN_PROCESS: "in-process",
} as const;

export type AdminTurnPipeline = (typeof ADMIN_TURN_PIPELINE)[keyof typeof ADMIN_TURN_PIPELINE];

export interface AdminCatalogTool {
  name: string;
  description: string;
  inputSchema: string;
  definitionChars: number;
  loading: AdminToolLoading;
  gate: string | null;
}

export interface AdminPromptSection {
  heading: string | null;
  chars: number;
}

export interface AdminCatalogPrompt {
  label: string;
  source: string;
  chars: number;
  sections: AdminPromptSection[];
  text: string;
}

export interface AdminCatalogLimit {
  group: string;
  label: string;
  constant: string;
  unit: AdminLimitUnit;
  value: number;
}

export interface AdminCatalog {
  generatedAt: number;
  tools: AdminCatalogTool[];
  prompts: AdminCatalogPrompt[];
  limits: AdminCatalogLimit[];
  pipeline: AdminTurnPipeline;
}
