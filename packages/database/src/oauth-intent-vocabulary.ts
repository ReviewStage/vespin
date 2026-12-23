export const OAUTH_INTENT_FLOW = {
  GITHUB_CONNECT: "github_connect",
  GITHUB_INSTALL: "github_install",
  INTEGRATION_INSTALL: "integration_install",
  CHATGPT_DEVICE: "chatgpt_device",
  GEMINI_PLAN: "gemini_plan",
} as const;

export type OAuthIntentFlow = (typeof OAUTH_INTENT_FLOW)[keyof typeof OAUTH_INTENT_FLOW];
