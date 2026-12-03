import Constants from "expo-constants";

export function buildWords(): string {
  const version = Constants.expoConfig?.version ?? "";
  const build = Constants.expoConfig?.ios?.buildNumber;

  return build === undefined ? version : `${version} (${build})`;
}
