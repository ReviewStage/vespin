import * as Updates from "expo-updates";
import { crashReportsModule } from "./crash-reports-module.js";
import { runningUpdateId } from "./session-context.js";

export const INSTALLED_BUILD_NUMBER: string | undefined =
  crashReportsModule.installedBuildNumber() ?? undefined;

export const APP_BUILD =
  INSTALLED_BUILD_NUMBER === undefined ? undefined : { app_build: INSTALLED_BUILD_NUMBER };

export const OTA_UPDATE_ID: string | undefined = runningUpdateId(Updates);

export const OTA_CHANNEL: string | undefined = Updates.channel || undefined;
