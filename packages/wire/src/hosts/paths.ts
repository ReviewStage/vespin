export const HOST_PATH = {
  ALL: "/api/hosts",
  PRESENCE: "/api/hosts/presence",
  ALLOWED_APPS: "/api/hosts/allowed-apps",
  APP_ICON: "/api/hosts/app-icon",
  REMOVE: "/api/hosts/remove",
  MACHINE_CHANGE: "/api/hosts/machine",
  MACHINE_REMOVE: "/api/hosts/machine/remove",
  MACHINE_ASK_ANSWER: "/api/hosts/machine/ask",
  PAIRING: "/api/hosts/pairing",
  PAIRING_APPROVE: "/api/hosts/pairing/approve",
  PAIRING_DENY: "/api/hosts/pairing/deny",
} as const;
