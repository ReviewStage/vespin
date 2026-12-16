import Constants from "expo-constants";
import { INSTALLED_BUILD_NUMBER } from "./installed-build.js";

export function buildWords(): string {
  const version = Constants.expoConfig?.version ?? "";
  const build = INSTALLED_BUILD_NUMBER;

  return build === undefined ? version : `${version} (${build})`;
}
