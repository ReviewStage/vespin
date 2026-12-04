const fs = require("node:fs");
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");
const { getSentryExpoConfig } = require("@sentry/react-native/metro");

const REPOSITORY_ROOT = path.resolve(__dirname, "..", "..");
const WORKSPACE_SCOPE = "@repo/";

const SOURCE_EXTENSIONS = [".ts", ".tsx", ".js"];

function readWorkspacePackages() {
  const packages = new Map();
  const root = path.join(REPOSITORY_ROOT, "packages");

  for (const folder of fs.readdirSync(root)) {
    const manifestPath = path.join(root, folder, "package.json");

    if (!fs.existsSync(manifestPath)) continue;
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    packages.set(manifest.name, { directory: path.join(root, folder), exports: manifest.exports });
  }

  return packages;
}

function sourceFileFor(directory, target) {
  const stem = target.replace(/\.js$/u, "");

  for (const extension of SOURCE_EXTENSIONS) {
    const candidate = path.join(directory, `${stem}${extension}`);

    if (fs.existsSync(candidate)) return candidate;
  }

  return undefined;
}

function exportTarget(exportsTable, subpath) {
  const entry =
    String(exportsTable) === exportsTable && subpath === "."
      ? exportsTable
      : exportsTable?.[subpath];

  if (String(entry) === entry) return entry;

  if (entry instanceof Object) return entry["react-native"] ?? entry.import ?? entry.default;

  return undefined;
}

const workspacePackages = readWorkspacePackages();

function workspaceConfig(projectRoot, options) {
  const config = getDefaultConfig(projectRoot, options);
  config.resolver.resolveRequest = (context, moduleName, platform) => {
    if (moduleName.startsWith(WORKSPACE_SCOPE)) {
      const slash = moduleName.indexOf("/", WORKSPACE_SCOPE.length);
      const packageName = slash === -1 ? moduleName : moduleName.slice(0, slash);
      const subpath = slash === -1 ? "." : `.${moduleName.slice(slash)}`;
      const workspacePackage = workspacePackages.get(packageName);

      if (workspacePackage) {
        const target = exportTarget(workspacePackage.exports, subpath);
        const filePath = target && sourceFileFor(workspacePackage.directory, target);

        if (!filePath) {
          throw new Error(
            `${moduleName} is not a door of ${packageName}: its package.json exports no "${subpath}"`,
          );
        }

        return { type: "sourceFile", filePath };
      }
    }

    try {
      return context.resolveRequest(context, moduleName, platform);
    } catch (error) {
      if (!moduleName.startsWith(".") || !moduleName.endsWith(".js")) throw error;
      const filePath = sourceFileFor(path.dirname(context.originModulePath), moduleName);

      if (!filePath) throw error;

      return { type: "sourceFile", filePath };
    }
  };

  return config;
}

module.exports = getSentryExpoConfig(__dirname, {
  getDefaultConfig: workspaceConfig,
  includeWebReplay: false,
  includeWebFeedback: false,
  injectReleaseForWeb: false,
  optionsFile: false,
});
