import { spawnSync } from "node:child_process";
import { join } from "node:path";

const ORG = "stage-review";
const PROJECT = "vespin-web";

const URL_PREFIX = "~/opt/agent/agent-runner";

const release = process.env.VERCEL_GIT_COMMIT_SHA;

const uploads =
  Boolean(process.env.SENTRY_AUTH_TOKEN) &&
  process.env.VERCEL_ENV === "production" &&
  release !== undefined;

if (uploads) {
  const dist = join(import.meta.dirname, "..", "dist");

  const result = spawnSync(
    "sentry-cli",
    [
      "sourcemaps",
      "upload",
      "--org",
      ORG,
      "--project",
      PROJECT,
      "--release",
      release,
      "--url-prefix",
      URL_PREFIX,
      dist,
    ],
    { stdio: "inherit" },
  );

  if (result.status !== 0) {
    console.warn(
      "warning: the runner's source-map upload to Sentry failed, so the build goes on without it",
    );
  }
}
