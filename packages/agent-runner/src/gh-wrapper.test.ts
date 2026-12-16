import { execFile } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";
import { temporaryDirectory } from "@repo/wire/testing";
import { Predicate } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { ensureGhWrapperPath, LAZY_GH_WRAPPER_SCRIPT } from "./gh-wrapper.js";
import { toolEnvOf } from "./launch.js";
import { RUNNER_ENV, RUNNER_PLACE } from "./protocol.js";

const execFileAsync = promisify(execFile);

const REAL_CURL = "/usr/bin/curl";

const BOX_TOKEN = "box-claims-secret-token-for-gh-test";
const MINTED_GH_TOKEN = "minted-github-token-in-memory-only";

interface RecordedRequest {
  readonly method: string | undefined;
  readonly authorization: string | undefined;
  readonly body: string;
}

const servers: Server[] = [];

function readRequestBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function startCredentialServer(
  responder: (recorded: RecordedRequest) => { readonly status: number; readonly body: string },
): Promise<{ readonly url: string; readonly requests: RecordedRequest[] }> {
  const requests: RecordedRequest[] = [];

  const server = createServer(async (req, res) => {
    const body = await readRequestBody(req);

    const recorded: RecordedRequest = {
      method: req.method,
      authorization: req.headers.authorization,
      body,
    };

    requests.push(recorded);

    const answer = responder(recorded);
    res.writeHead(answer.status, { "content-type": "text/plain" });
    res.end(answer.body);
  });

  servers.push(server);

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const address = server.address();

  if (address === null || Predicate.isString(address)) {
    throw new Error("expected credential test server to bind a tcp port");
  }

  return { url: `http://127.0.0.1:${address.port}/api/agents/git-credential`, requests };
}

function writeExecutable(path: string, contents: string): void {
  writeFileSync(path, contents, { mode: 0o755 });
  chmodSync(path, 0o755);
}

function setupHarness(root: string) {
  const home = join(root, "home");
  const wrapperDir = join(root, "wrapper-bin");
  const fakeBin = join(root, "fake-bin");
  const curlArgsFile = join(root, "curl-args.txt");

  mkdirSync(home, { recursive: true });
  mkdirSync(wrapperDir, { recursive: true });
  mkdirSync(fakeBin, { recursive: true });

  const wrapperPath = join(wrapperDir, "gh");
  writeExecutable(wrapperPath, LAZY_GH_WRAPPER_SCRIPT);

  writeExecutable(
    join(fakeBin, "gh"),
    [
      "#!/usr/bin/env bash",
      'printf "GH_TOKEN=%s\\n" "${GH_TOKEN:-}"',
      'printf "GITHUB_TOKEN=%s\\n" "${GITHUB_TOKEN:-}"',
      'printf "ARGS=%s\\n" "$*"',
      "",
    ].join("\n"),
  );

  writeExecutable(
    join(fakeBin, "curl"),
    [
      "#!/usr/bin/env bash",
      `printf "%s\\n" "$@" > "${curlArgsFile}"`,
      `exec "${REAL_CURL}" "$@"`,
      "",
    ].join("\n"),
  );

  const pathEnv = [wrapperDir, fakeBin, "/usr/bin", "/bin"].join(delimiter);

  return { home, wrapperPath, fakeBin, curlArgsFile, pathEnv };
}

function collectFiles(dir: string): string[] {
  const found: string[] = [];

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);

    if (entry.isDirectory()) {
      found.push(...collectFiles(full));
    } else {
      found.push(full);
    }
  }

  return found;
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        }),
    ),
  );
});

describe("lazy gh wrapper", () => {
  it("fetches GH_TOKEN lazily via stdin curl -K - without leaking the token to argv or disk", async (t) => {
    const root = await temporaryDirectory(t, "vespin-gh-wrapper-");
    const harness = setupHarness(root);

    const server = await startCredentialServer(() => ({
      status: 200,
      body: `username=x-access-token\npassword=${MINTED_GH_TOKEN}\n`,
    }));

    const { stdout } = await execFileAsync(harness.wrapperPath, ["pr", "view", "42"], {
      cwd: root,
      env: {
        HOME: harness.home,
        PATH: harness.pathEnv,
        [RUNNER_ENV.GIT_CREDENTIAL_URL]: server.url,
        [RUNNER_ENV.GIT_CREDENTIAL_TOKEN]: BOX_TOKEN,
      },
    });

    expect(stdout).toBe(`GH_TOKEN=${MINTED_GH_TOKEN}\nGITHUB_TOKEN=\nARGS=pr view 42\n`);
    expect(server.requests).toHaveLength(1);
    expect(server.requests[0]).toEqual({
      method: "POST",
      authorization: `Bearer ${BOX_TOKEN}`,
      body: "protocol=https\nhost=github.com\n",
    });

    const curlArgs = readFileSync(harness.curlArgsFile, "utf8");
    expect(curlArgs.startsWith("-q\n")).toBe(true);
    expect(curlArgs).toContain("-K\n-");
    expect(curlArgs).not.toContain(BOX_TOKEN);
    expect(curlArgs).not.toContain("Authorization");
    expect(collectFiles(harness.home)).toEqual([]);
  });

  it("ignores ~/.curlrc tracing so secrets are never written to a trace file", async (t) => {
    const root = await temporaryDirectory(t, "vespin-gh-curlrc-");
    const harness = setupHarness(root);
    const traceFile = join(root, "curl-trace.log");
    writeFileSync(join(harness.home, ".curlrc"), `trace-ascii = "${traceFile}"\n`);

    const server = await startCredentialServer(() => ({
      status: 200,
      body: `username=x-access-token\npassword=${MINTED_GH_TOKEN}\n`,
    }));

    const { stdout } = await execFileAsync(harness.wrapperPath, ["auth", "status"], {
      cwd: root,
      env: {
        HOME: harness.home,
        PATH: harness.pathEnv,
        [RUNNER_ENV.GIT_CREDENTIAL_URL]: server.url,
        [RUNNER_ENV.GIT_CREDENTIAL_TOKEN]: BOX_TOKEN,
      },
    });

    expect(stdout).toBe(`GH_TOKEN=${MINTED_GH_TOKEN}\nGITHUB_TOKEN=\nARGS=auth status\n`);
    expect(existsSync(traceFile)).toBe(false);
  });

  it("includes the origin repository path and shows gh its GitHub remote when invoked inside a checkout whose remote git rewrites onto the proxy", async (t) => {
    const root = await temporaryDirectory(t, "vespin-gh-repo-");
    const harness = setupHarness(root);

    writeExecutable(
      join(harness.fakeBin, "gh"),
      [
        "#!/usr/bin/env bash",
        'if [ "$1 $2" = "auth git-credential" ]; then printf "username=x-access-token\\npassword=%s\\n" "$GH_TOKEN"; exit 0; fi',
        'printf "GH_TOKEN=%s\\n" "${GH_TOKEN:-}"',
        'printf "REMOTE=%s\\n" "$(git remote get-url origin)"',
        'printf "OWN_%s\\n" "$(printf "url=https://github.com/Acme/Relay.git\\n" | GIT_TERMINAL_PROMPT=0 git credential fill 2>/dev/null | grep ^password=)"',
        'printf "OTHER_%s\\n" "$(printf "url=https://github.com/Other/Repo.git\\n" | GIT_TERMINAL_PROMPT=0 git credential fill 2>/dev/null | grep ^password=)"',
        'printf "HEADER=%s\\n" "$(git config --get http.https://app.test/api/sandbox/git-proxy/.extraHeader)"',
        "",
      ].join("\n"),
    );
    const repo = join(root, "repo");
    mkdirSync(repo, { recursive: true });
    await execFileAsync("git", ["init", "--quiet"], { cwd: repo });
    await execFileAsync("git", ["remote", "add", "origin", "https://github.com/Acme/Relay.git"], {
      cwd: repo,
    });

    const server = await startCredentialServer(() => ({
      status: 200,
      body: `username=octocat\npassword=${MINTED_GH_TOKEN}`,
    }));

    const { stdout } = await execFileAsync(harness.wrapperPath, ["repo", "view"], {
      cwd: repo,
      env: {
        HOME: harness.home,
        PATH: harness.pathEnv,
        [RUNNER_ENV.GIT_CREDENTIAL_URL]: server.url,
        [RUNNER_ENV.GIT_CREDENTIAL_TOKEN]: BOX_TOKEN,
        GIT_CONFIG_COUNT: "2",
        GIT_CONFIG_KEY_0: "url.https://app.test/api/sandbox/git-proxy/.insteadOf",
        GIT_CONFIG_VALUE_0: "https://github.com/",
        GIT_CONFIG_KEY_1: "http.https://app.test/api/sandbox/git-proxy/.extraHeader",
        GIT_CONFIG_VALUE_1: "Authorization: Bearer proxy",
      },
    });

    expect(stdout).toBe(
      [
        `GH_TOKEN=${MINTED_GH_TOKEN}`,
        "REMOTE=https://github.com/Acme/Relay.git",
        `OWN_password=${MINTED_GH_TOKEN}`,
        "OTHER_",
        "HEADER=Authorization: Bearer proxy",
        "",
      ].join("\n"),
    );
    expect(server.requests[0]?.body).toBe("protocol=https\nhost=github.com\npath=Acme/Relay.git\n");
  });

  it("keeps a checkout's pushes on the proxy and its reads on the read-only helper under gh, while gh sees its GitHub remote", async (t) => {
    const root = await temporaryDirectory(t, "vespin-gh-push-proxy-");
    const harness = setupHarness(root);

    writeExecutable(
      join(harness.fakeBin, "gh"),
      [
        "#!/usr/bin/env bash",
        'printf "GH_TOKEN=%s\\n" "${GH_TOKEN:-}"',
        'printf "REMOTE=%s\\n" "$(git remote get-url origin)"',
        'printf "PUSH=%s\\n" "$(git remote get-url --push origin)"',
        'printf "OWN_%s\\n" "$(printf "url=https://github.com/Acme/Relay.git\\n" | GIT_TERMINAL_PROMPT=0 git credential fill 2>/dev/null | grep ^password=)"',
        "",
      ].join("\n"),
    );
    const repo = join(root, "repo");
    mkdirSync(repo, { recursive: true });
    await execFileAsync("git", ["init", "--quiet"], { cwd: repo });
    await execFileAsync("git", ["remote", "add", "origin", "https://github.com/Acme/Relay.git"], {
      cwd: repo,
    });

    const server = await startCredentialServer(() => ({
      status: 200,
      body: `username=x-access-token\npassword=${MINTED_GH_TOKEN}`,
    }));

    const { stdout } = await execFileAsync(harness.wrapperPath, ["pr", "create"], {
      cwd: repo,
      env: {
        HOME: harness.home,
        PATH: harness.pathEnv,
        [RUNNER_ENV.GIT_CREDENTIAL_URL]: server.url,
        [RUNNER_ENV.GIT_CREDENTIAL_TOKEN]: BOX_TOKEN,
        GIT_CONFIG_COUNT: "5",
        GIT_CONFIG_KEY_0: "url.https://app.test/api/sandbox/git-proxy/.pushInsteadOf",
        GIT_CONFIG_VALUE_0: "https://github.com/",
        GIT_CONFIG_KEY_1: "http.https://app.test/api/sandbox/git-proxy/.extraHeader",
        GIT_CONFIG_VALUE_1: "Authorization: Bearer proxy",
        GIT_CONFIG_KEY_2: "credential.https://github.com.helper",
        GIT_CONFIG_VALUE_2: "",
        GIT_CONFIG_KEY_3: "credential.https://github.com.helper",
        GIT_CONFIG_VALUE_3:
          "!f() { echo username=x-access-token; echo password=read-only-token; }; f",
        GIT_CONFIG_KEY_4: "credential.https://github.com.useHttpPath",
        GIT_CONFIG_VALUE_4: "true",
      },
    });

    expect(stdout).toBe(
      [
        `GH_TOKEN=${MINTED_GH_TOKEN}`,
        "REMOTE=https://github.com/Acme/Relay.git",
        "PUSH=https://app.test/api/sandbox/git-proxy/Acme/Relay.git",
        "OWN_password=read-only-token",
        "",
      ].join("\n"),
    );
  });

  it("passes through untouched without calling curl when GH_TOKEN is already set", async (t) => {
    const root = await temporaryDirectory(t, "vespin-gh-pass-gh-");
    const harness = setupHarness(root);

    const server = await startCredentialServer(() => ({
      status: 200,
      body: `username=x-access-token\npassword=${MINTED_GH_TOKEN}\n`,
    }));

    const { stdout } = await execFileAsync(harness.wrapperPath, ["api", "user"], {
      cwd: root,
      env: {
        HOME: harness.home,
        PATH: harness.pathEnv,
        GH_TOKEN: "existing-gh-token",
        [RUNNER_ENV.GIT_CREDENTIAL_URL]: server.url,
        [RUNNER_ENV.GIT_CREDENTIAL_TOKEN]: BOX_TOKEN,
      },
    });

    expect(stdout).toBe("GH_TOKEN=existing-gh-token\nGITHUB_TOKEN=\nARGS=api user\n");
    expect(server.requests).toHaveLength(0);
    expect(existsSync(harness.curlArgsFile)).toBe(false);
  });

  it("passes through untouched without calling curl when GITHUB_TOKEN is already set", async (t) => {
    const root = await temporaryDirectory(t, "vespin-gh-pass-github-");
    const harness = setupHarness(root);

    const server = await startCredentialServer(() => ({
      status: 200,
      body: `username=x-access-token\npassword=${MINTED_GH_TOKEN}\n`,
    }));

    const { stdout } = await execFileAsync(harness.wrapperPath, ["api", "user"], {
      cwd: root,
      env: {
        HOME: harness.home,
        PATH: harness.pathEnv,
        GITHUB_TOKEN: "existing-github-token",
        [RUNNER_ENV.GIT_CREDENTIAL_URL]: server.url,
        [RUNNER_ENV.GIT_CREDENTIAL_TOKEN]: BOX_TOKEN,
      },
    });

    expect(stdout).toBe("GH_TOKEN=\nGITHUB_TOKEN=existing-github-token\nARGS=api user\n");
    expect(server.requests).toHaveLength(0);
    expect(existsSync(harness.curlArgsFile)).toBe(false);
  });

  it("passes through untouched when credential env vars are absent", async (t) => {
    const root = await temporaryDirectory(t, "vespin-gh-no-env-");
    const harness = setupHarness(root);

    const { stdout } = await execFileAsync(harness.wrapperPath, ["--version"], {
      cwd: root,
      env: {
        HOME: harness.home,
        PATH: harness.pathEnv,
      },
    });

    expect(stdout).toBe("GH_TOKEN=\nGITHUB_TOKEN=\nARGS=--version\n");
    expect(existsSync(harness.curlArgsFile)).toBe(false);
  });

  it("still executes real gh without setting GH_TOKEN when the credential endpoint fails", async (t) => {
    const root = await temporaryDirectory(t, "vespin-gh-fail-");
    const harness = setupHarness(root);

    const server = await startCredentialServer(() => ({
      status: 401,
      body: "unauthorized",
    }));

    const { stdout } = await execFileAsync(harness.wrapperPath, ["auth", "status"], {
      cwd: root,
      env: {
        HOME: harness.home,
        PATH: harness.pathEnv,
        [RUNNER_ENV.GIT_CREDENTIAL_URL]: server.url,
        [RUNNER_ENV.GIT_CREDENTIAL_TOKEN]: BOX_TOKEN,
      },
    });

    expect(stdout).toBe("GH_TOKEN=\nGITHUB_TOKEN=\nARGS=auth status\n");
    expect(server.requests).toHaveLength(1);
    expect(collectFiles(harness.home)).toEqual([]);
  });
});

describe("ensureGhWrapperPath", () => {
  it("writes ~/.config/vespin/bin/gh (0755) and prepends it to PATH when the baked wrapper is absent", async (t) => {
    const root = await temporaryDirectory(t, "vespin-gh-fallback-");
    const home = join(root, "home");
    const fakeBin = join(root, "fake-bin");
    const missingBaked = join(root, "no-baked-gh");
    mkdirSync(home, { recursive: true });
    mkdirSync(fakeBin, { recursive: true });

    writeExecutable(
      join(fakeBin, "gh"),
      '#!/usr/bin/env bash\nprintf "GH_TOKEN=%s\\n" "${GH_TOKEN:-}"\n',
    );

    const server = await startCredentialServer(() => ({
      status: 200,
      body: `username=x-access-token\npassword=${MINTED_GH_TOKEN}\n`,
    }));

    const basePath = [fakeBin, "/usr/bin", "/bin"].join(delimiter);

    const updatedPath = ensureGhWrapperPath(
      {
        HOME: home,
        PATH: basePath,
        [RUNNER_ENV.GIT_CREDENTIAL_URL]: server.url,
        [RUNNER_ENV.GIT_CREDENTIAL_TOKEN]: BOX_TOKEN,
      },
      missingBaked,
    );

    const expectedDir = join(home, ".config", "vespin", "bin");
    const expectedWrapper = join(expectedDir, "gh");

    expect(updatedPath).toBe(`${expectedDir}${delimiter}${basePath}`);
    expect(statSync(expectedWrapper).mode & 0o777).toBe(0o755);

    const { stdout } = await execFileAsync("gh", [], {
      cwd: root,
      env: {
        HOME: home,
        PATH: updatedPath,
        [RUNNER_ENV.GIT_CREDENTIAL_URL]: server.url,
        [RUNNER_ENV.GIT_CREDENTIAL_TOKEN]: BOX_TOKEN,
      },
    });

    expect(stdout).toBe(`GH_TOKEN=${MINTED_GH_TOKEN}\n`);
  });

  it("atomically replaces a pre-existing symlink without modifying its target", async (t) => {
    const root = await temporaryDirectory(t, "vespin-gh-symlink-");
    const home = join(root, "home");
    const binDir = join(home, ".config", "vespin", "bin");
    const target = join(root, "untouched-target");
    mkdirSync(binDir, { recursive: true });
    writeFileSync(target, "original-content\n");
    symlinkSync(target, join(binDir, "gh"));

    const updatedPath = ensureGhWrapperPath(
      {
        HOME: home,
        PATH: "/usr/bin:/bin",
        [RUNNER_ENV.GIT_CREDENTIAL_URL]: "https://app.test/api/agents/git-credential",
        [RUNNER_ENV.GIT_CREDENTIAL_TOKEN]: BOX_TOKEN,
      },
      join(root, "missing"),
    );

    expect(updatedPath).toBe(`${binDir}:/usr/bin:/bin`);
    expect(readFileSync(target, "utf8")).toBe("original-content\n");
    expect(readFileSync(join(binDir, "gh"), "utf8")).toBe(LAZY_GH_WRAPPER_SCRIPT);
  });

  it("does not write the fallback wrapper when the baked wrapper already supports lazy credentials", async (t) => {
    const root = await temporaryDirectory(t, "vespin-gh-baked-");
    const home = join(root, "home");
    const baked = join(root, "baked-gh");
    mkdirSync(home, { recursive: true });
    writeExecutable(baked, LAZY_GH_WRAPPER_SCRIPT);

    const updatedPath = ensureGhWrapperPath(
      {
        HOME: home,
        PATH: "/usr/local/bin:/usr/bin:/bin",
        [RUNNER_ENV.GIT_CREDENTIAL_URL]: "https://app.test/api/agents/git-credential",
        [RUNNER_ENV.GIT_CREDENTIAL_TOKEN]: BOX_TOKEN,
      },
      baked,
    );

    expect(updatedPath).toBeUndefined();
    expect(existsSync(join(home, ".config", "vespin", "bin", "gh"))).toBe(false);
  });

  it.for([
    {
      case: "lacks VESPIN_GIT_CREDENTIAL_URL",
      script: '#!/usr/bin/env bash\nexec /usr/bin/gh "$@"\n',
    },
    {
      case: "reads the origin git rewrites onto the proxy",
      script: LAZY_GH_WRAPPER_SCRIPT.replace(
        "git config --get remote.origin.url",
        "git remote get-url origin",
      ),
    },
    {
      case: "leaves git under gh without a credential for the checkout",
      script: LAZY_GH_WRAPPER_SCRIPT.replace(
        'for scope in "https://github.com/${repo_path}" "https://github.com/${repo_path%.git}"',
        'for scope in "https://github.com"',
      ),
    },
    {
      case: "hands gh git's proxy rewrite of its remotes",
      script: LAZY_GH_WRAPPER_SCRIPT.replace('export GIT_CONFIG_COUNT="$kept"', ""),
    },
  ])("replaces an older baked wrapper that $case", async ({ script }, t) => {
    const root = await temporaryDirectory(t, "vespin-gh-old-baked-");
    const home = join(root, "home");
    const oldBaked = join(root, "old-baked-gh");
    mkdirSync(home, { recursive: true });
    writeExecutable(oldBaked, script);

    const updatedPath = ensureGhWrapperPath(
      {
        HOME: home,
        PATH: "/usr/local/bin:/usr/bin:/bin",
        [RUNNER_ENV.GIT_CREDENTIAL_URL]: "https://app.test/api/agents/git-credential",
        [RUNNER_ENV.GIT_CREDENTIAL_TOKEN]: BOX_TOKEN,
      },
      oldBaked,
    );

    const expectedDir = join(home, ".config", "vespin", "bin");
    expect(updatedPath).toBe(`${expectedDir}:/usr/local/bin:/usr/bin:/bin`);
    expect(existsSync(join(expectedDir, "gh"))).toBe(true);
  });

  it("is a no-op on hosts or when credential env vars are absent", async (t) => {
    const root = await temporaryDirectory(t, "vespin-gh-noop-");
    const home = join(root, "home");
    mkdirSync(home, { recursive: true });

    expect(
      toolEnvOf({
        HOME: home,
        PATH: "/usr/bin:/bin",
        [RUNNER_ENV.PLACE]: RUNNER_PLACE.HOST,
        [RUNNER_ENV.GIT_CREDENTIAL_URL]: "https://app.test/api/agents/git-credential",
        [RUNNER_ENV.GIT_CREDENTIAL_TOKEN]: BOX_TOKEN,
      }),
    ).toEqual({});

    expect(
      ensureGhWrapperPath(
        {
          HOME: home,
          PATH: "/usr/bin:/bin",
        },
        join(root, "missing"),
      ),
    ).toBeUndefined();

    expect(existsSync(join(home, ".config", "vespin", "bin", "gh"))).toBe(false);
  });
});
