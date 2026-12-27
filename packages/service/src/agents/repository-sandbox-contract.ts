import { CLOUD_CHECKOUT_PATH } from "@repo/features/checkout-path";
import { SANDBOX_STATE_FOLDER } from "./sandbox-state-folder.js";

export const REPOSITORY_SANDBOX_CONTRACT = {
  PATH: {
    WORKSPACE: "/workspace",
    SEED: "/seed",
    CHECKOUT: CLOUD_CHECKOUT_PATH,
    CHECKOUT_RECORD: `${SANDBOX_STATE_FOLDER}/repository`,
    CHECKOUT_FAILED: `${SANDBOX_STATE_FOLDER}/checkout-failed`,
    COPIES_FAILED: `${SANDBOX_STATE_FOLDER}/copy-failed`,
    SETUP_LOG: "/tmp/vespin-setup.log",
  },
  VARIABLE: {
    REPOSITORY: "APP_REPOSITORY",
    BRANCH: "APP_BRANCH",
    DEFAULT_BRANCH: "APP_DEFAULT_BRANCH",
    URL: "APP_CLONE_URL",
    COMMAND: "APP_COMMAND",
    FOLDER: "APP_CHECKOUT_FOLDER",
    HELD_AT: "APP_CHECKOUT_HELD_AT",
  },
} as const;

export function inWorkspace(folder: string): string {
  return folder.slice(REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE.length + 1);
}
