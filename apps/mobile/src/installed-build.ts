import { crashReportsModule } from "./crash-reports-module.js";

export const INSTALLED_BUILD_NUMBER: string | undefined =
  crashReportsModule.installedBuildNumber() ?? undefined;

export const APP_BUILD =
  INSTALLED_BUILD_NUMBER === undefined ? undefined : { app_build: INSTALLED_BUILD_NUMBER };
