import { CLOUD_CHECKOUT_PATH } from "@repo/features/checkout-path";
import { SANDBOX_STATE_FOLDER } from "./sandbox-state-folder.js";

export const REPOSITORY_SANDBOX_CONTRACT = {
  PATH: {
    WORKSPACE: "/workspace",
    CHECKOUT: CLOUD_CHECKOUT_PATH,
    CHECKOUT_RECORD: `${SANDBOX_STATE_FOLDER}/repository`,
    SETUP_LOG: "/tmp/vespin-setup.log",
  },
  VARIABLE: {
    REPOSITORY: "APP_REPOSITORY",
    BRANCH: "APP_BRANCH",
    URL: "APP_CLONE_URL",
    COMMAND: "APP_COMMAND",
    FOLDER: "APP_CHECKOUT_FOLDER",
    KEEP: "APP_KEEP_FOLDERS",
    SYNC_LIST: "APP_SYNC_LIST",
    SYNC_ONE: "APP_SYNC_ONE",
  },
} as const;
