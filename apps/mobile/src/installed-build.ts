import { crashReportsModule } from "./crash-reports-module.js";

export const INSTALLED_BUILD_NUMBER: string | undefined =
  crashReportsModule.installedBuildNumber() ?? undefined;
