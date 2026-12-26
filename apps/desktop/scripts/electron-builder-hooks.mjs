import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { signAsync } from "@electron/osx-sign";
import { resolveAppFlavor } from "./app-flavor.mjs";
import { machOAboveMinimum } from "./mach-o-minimum.mjs";
import {
  BUNDLED_HOST_ENTITLEMENTS,
  MACOS_DEPLOYMENT_TARGET,
  macAppDesignatedRequirement,
} from "./package-config.mjs";
import { BUNDLED_HOST } from "./package-layout.mjs";
import {
  awaitNotarizationDecision,
  notaryInfoArguments,
  notaryLogArguments,
  notarySubmitArguments,
  RELEASE_LATEST_DMG_FILE_NAME,
  releaseDmgFileName,
  releaseZipFileName,
  resolveNotaryCredentials,
  stapleArguments,
} from "./release-config.mjs";

const ELECTRON_BUILDER_NOTARIZE_ENV = "APP_ELECTRON_BUILDER_NOTARIZE";

const BLOCK_MAP_VERSION = "2";

const SIGN_ATTEMPTS = 4;
const SIGN_RETRY_INTERVAL_MS = 5_000;

const STAPLE_ATTEMPTS = 6;
const STAPLE_RETRY_INTERVAL_MS = 30_000;

function sleep(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

async function submitForNotarization(artifactPath, credentials) {
  let notaryOutput;

  try {
    notaryOutput = execFileSync("xcrun", notarySubmitArguments(artifactPath, credentials), {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    });
  } catch (error) {
    notaryOutput = error.stdout?.toString() ?? "";

    if (!notaryOutput) throw error;
  }

  let submission;

  try {
    submission = JSON.parse(notaryOutput);
  } catch {
    process.stderr.write(notaryOutput);
    throw new Error("Could not parse the notarization response");
  }

  if (!submission.id) {
    process.stderr.write(notaryOutput);
    throw new Error("Apple did not return a notarization submission ID");
  }

  const readStatus = () => {
    try {
      return JSON.parse(
        execFileSync("xcrun", notaryInfoArguments(submission.id, credentials), {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "inherit"],
        }),
      ).status;
    } catch {
      return undefined;
    }
  };

  try {
    await awaitNotarizationDecision({ readStatus, wait: sleep });
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    execFileSync("xcrun", notaryLogArguments(submission.id, credentials), {
      stdio: "inherit",
    });
    throw new Error(`Apple did not accept ${artifactPath} for notarization`, { cause: error });
  }
}

function staple(artifactPath) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      execFileSync("xcrun", stapleArguments(artifactPath), { stdio: "inherit" });

      return;
    } catch (error) {
      if (attempt >= STAPLE_ATTEMPTS) throw error;
      process.stderr.write(`staple attempt ${attempt} of ${STAPLE_ATTEMPTS} failed; retrying\n`);
      sleep(STAPLE_RETRY_INTERVAL_MS);
    }
  }
}

export function electronBuilderSignOptions(configuration, { appId, teamIds }) {
  const appPath = path.resolve(configuration.app);
  const contents = path.join(appPath, "Contents");

  const smolvm = path.resolve(contents, "Resources", BUNDLED_HOST.smolvm.path);

  const ownEntitlements = new Map([
    [path.resolve(contents, BUNDLED_HOST.launcherPath), BUNDLED_HOST_ENTITLEMENTS.launcher],
    [
      path.resolve(contents, BUNDLED_HOST.smolvmService.launcherPath),
      BUNDLED_HOST_ENTITLEMENTS.launcher,
    ],
    [path.resolve(contents, BUNDLED_HOST.nodePath), BUNDLED_HOST_ENTITLEMENTS.node],
    [path.join(smolvm, BUNDLED_HOST.smolvm.binary), BUNDLED_HOST_ENTITLEMENTS.smolvm],
  ]);

  const smolvmData = (filePath) =>
    path.dirname(path.resolve(filePath)) === smolvm &&
    BUNDLED_HOST.smolvm.data.includes(path.extname(filePath));

  const appRequirements =
    teamIds === undefined
      ? {}
      : { requirements: `=${macAppDesignatedRequirement({ appId, teamIds })}` };

  return {
    ...configuration,
    ignore: [...[configuration.ignore ?? []].flat(), smolvmData],
    optionsForFile: (filePath) => {
      const fileOptions = configuration.optionsForFile(filePath);
      const resolvedPath = path.resolve(filePath);

      if (resolvedPath === appPath) return { ...fileOptions, ...appRequirements };

      const entitlements = ownEntitlements.get(resolvedPath);

      return entitlements === undefined
        ? fileOptions
        : { ...fileOptions, entitlements: [...entitlements] };
    },
  };
}

function assertDesignatedRequirement(appPath, teamIds) {
  const requirement = execFileSync("codesign", ["-d", "-r-", appPath], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });

  const designated = requirement.split("\n").find((line) => line.startsWith("designated =>"));

  for (const teamId of teamIds) {
    if (designated?.includes(teamId)) continue;
    throw new Error(
      `${appPath} is not signed with a designated requirement naming team ${teamId}: ${designated ?? "none"}`,
    );
  }
}

export async function signElectronBuilderApp(configuration, signing) {
  const options = electronBuilderSignOptions(configuration, signing);
  const { teamIds } = signing;

  for (let attempt = 1; ; attempt += 1) {
    try {
      await signAsync(options);
      break;
    } catch (error) {
      if (attempt >= SIGN_ATTEMPTS) throw error;
      sleep(SIGN_RETRY_INTERVAL_MS * attempt);
    }
  }

  if (teamIds !== undefined) assertDesignatedRequirement(configuration.app, teamIds);
}

function assertPackagedMinimumSystemVersion(appPath) {
  const above = machOAboveMinimum(appPath, MACOS_DEPLOYMENT_TARGET);

  if (above.length > 0) {
    const listed = above.map((file) => `  ${file.path}: macOS ${file.minimum}`).join("\n");

    throw new Error(
      `These files in ${appPath} need a newer macOS than its minimum, ${MACOS_DEPLOYMENT_TARGET}:\n${listed}`,
    );
  }
}

function assertPackagedProductionBundles(appPath) {
  const hostLib = path.join(appPath, "Contents", "Resources", BUNDLED_HOST.libPath);
  const desktopDist = fileURLToPath(new URL("../dist", import.meta.url));

  execFileSync(
    fileURLToPath(new URL("../../../scripts/assert-production-bundles.sh", import.meta.url)),
    [
      path.join(hostLib, "vespin-host.mjs"),
      path.join(hostLib, "agent-runner.mjs"),
      path.join(desktopDist, "main.js"),
      path.join(desktopDist, "preload.js"),
      desktopDist,
    ],
    { stdio: "inherit" },
  );
}

export function assertPackagedApp(context) {
  const appPath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);

  assertPackagedMinimumSystemVersion(appPath);
  assertPackagedProductionBundles(appPath);
}

function shouldNotarize() {
  return process.env[ELECTRON_BUILDER_NOTARIZE_ENV] === "1";
}

export async function notarizeElectronBuilderApp(context) {
  if (!shouldNotarize()) return;
  const credentials = resolveNotaryCredentials(process.env);
  const appBundle = `${context.packager.appInfo.productFilename}.app`;
  const appPath = path.join(context.appOutDir, appBundle);
  const submissionDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "builder-notary-"));

  try {
    const submissionPath = path.join(submissionDirectory, `${appBundle}.zip`);
    execFileSync("ditto", ["-c", "-k", "--keepParent", appPath, submissionPath], {
      stdio: "inherit",
    });
    await submitForNotarization(submissionPath, credentials);
    staple(appPath);
  } finally {
    fs.rmSync(submissionDirectory, { recursive: true, force: true });
  }
}

function assertBlockMapOfZip(zipPath) {
  const blockMapPath = `${zipPath}.blockmap`;

  if (!fs.existsSync(blockMapPath))
    throw new Error(`electron-builder did not write ${blockMapPath}`);

  const blockMap = JSON.parse(zlib.gunzipSync(fs.readFileSync(blockMapPath)).toString());

  if (blockMap.version !== BLOCK_MAP_VERSION) {
    throw new Error(
      `${blockMapPath} is block map version ${blockMap.version}, not ${BLOCK_MAP_VERSION}`,
    );
  }

  const mappedBytes = blockMap.files
    .flatMap((file) => file.sizes)
    .reduce((total, size) => total + size, 0);

  if (mappedBytes !== fs.statSync(zipPath).size) {
    throw new Error(`${blockMapPath} maps ${mappedBytes} bytes, not the ${zipPath} beside it`);
  }
}

function writeSha256(artifactPath) {
  const output = execFileSync("shasum", ["-a", "256", path.basename(artifactPath)], {
    cwd: path.dirname(artifactPath),
    encoding: "utf8",
  });

  fs.writeFileSync(`${artifactPath}.sha256`, output);

  return `${artifactPath}.sha256`;
}

export async function finalizeElectronBuilderArtifacts(buildResult) {
  const artifacts = [...buildResult.artifactPaths];

  const builtTargets = [...buildResult.platformToTargets.values()].flatMap((targets) => [
    ...targets.keys(),
  ]);

  if (!builtTargets.includes("dmg")) return artifacts;

  const { version } = JSON.parse(
    fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );

  const flavor = resolveAppFlavor(process.env);
  const outputDirectory = buildResult.outDir;
  const dmgPath = path.join(outputDirectory, releaseDmgFileName(version, flavor.artifactName));
  const zipPath = path.join(outputDirectory, releaseZipFileName(version, flavor.artifactName));

  if (!fs.existsSync(dmgPath)) throw new Error(`electron-builder did not write ${dmgPath}`);

  if (!fs.existsSync(zipPath)) throw new Error(`electron-builder did not write ${zipPath}`);

  assertBlockMapOfZip(zipPath);

  if (shouldNotarize()) {
    const credentials = resolveNotaryCredentials(process.env);
    await submitForNotarization(dmgPath, credentials);
    staple(dmgPath);
  }

  artifacts.push(writeSha256(dmgPath), writeSha256(zipPath));

  if (!flavor.updates) return artifacts;

  const latestDmgPath = path.join(outputDirectory, RELEASE_LATEST_DMG_FILE_NAME);
  fs.copyFileSync(dmgPath, latestDmgPath);
  artifacts.push(latestDmgPath);

  return artifacts;
}
