const INTEGRATIONS = "/api/account/integrations";

export const INTEGRATIONS_PATH = {
  ALL: INTEGRATIONS,
  SETTLE: `${INTEGRATIONS}/settle`,
  GITHUB: `${INTEGRATIONS}/github`,
} as const;
