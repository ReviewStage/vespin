import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { it } from "@effect/vitest";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { temporaryDirectory } from "@repo/wire/testing";
import { Effect, Predicate, Redacted } from "effect";
import { expect, type TestContext } from "vitest";
import { boxShellToolsOnPath } from "../testing/box-shell-tools.js";
import {
  type BoxHelper,
  boxRunnerEnv,
  cloneConfigFile,
  GITHUB_SETUP_MODE,
  GITHUB_SETUP_SCRIPT,
  githubCredentialSetup,
  githubHeaderFiles,
} from "./github-credential.js";

const run = promisify(execFile);

const SERVICE_URL = "https://app.test/api/agents/git-credential";

const BOX_TOKEN = "box-token-fixture";

const PROXY_URL = "https://app.test/api/sandbox/git-proxy/";

const PROXY_TOKEN = "proxy-token-fixture";

const CURL_SHIM = [
  "#!/bin/sh",
  'header=""; url=""',
  'while [ "$#" -gt 0 ]; do',
  '  case "$1" in --header) header="${2#@}"; shift 2 ;; --max-time) shift 2 ;; -*) shift ;; *) url="$1"; shift ;; esac',
  "done",
  `[ "$url" = "${SERVICE_URL}" ] || exit 22`,
  `grep -qx "Authorization: Bearer ${BOX_TOKEN}" "$header" || exit 22`,
  'cat > "$HOME/asked"',
  'asks=$(( $(cat "$HOME/asks" 2>/dev/null || echo 0) + 1 )); echo "$asks" > "$HOME/asks"',
  "printf 'username=x-access-token\\npassword=fresh-%s\\n' \"$asks\"",
].join("\n");

const GH_SHIM = [
  "#!/bin/sh",
  '[ "$1 $2" = "auth login" ] && printf \'%s\\n\' "$(cat)" >> "$HOME/gh-logins"',
  '[ "$1 $2 $3" = "auth git-credential get" ] && printf \'username=x-access-token\\npassword=%s\\n\' "$(tail -n 1 "$HOME/gh-logins")"',
  "exit 0",
].join("\n");

const GIT_ASK = "protocol=https\nhost=github.com\npath=Acme/Relay.git\n\n";

const LAUNCH_CREDENTIAL = {
  token: Redacted.make("ghs_launch_fixture"),
  fullName: "Acme/Relay",
  access: { kind: GITHUB_ACCESS.APP },
} as const;

const setUpHome = async (t: TestContext, helper: BoxHelper | undefined) => {
  boxShellToolsOnPath();
  const root = await temporaryDirectory(t, "git-credential-");
  const home = join(root, "home");
  const bin = join(root, "bin");
  await mkdir(bin, { recursive: true });
  await writeFile(join(bin, "curl"), CURL_SHIM, { mode: 0o755 });
  await writeFile(join(bin, "gh"), GH_SHIM, { mode: 0o755 });

  const setup = githubCredentialSetup(LAUNCH_CREDENTIAL, helper);

  for (const file of setup.files) {
    if (file.contents === undefined) continue;
    await mkdir(dirname(join(home, file.path)), { recursive: true });
    await writeFile(join(home, file.path), Redacted.value(file.contents), { mode: 0o600 });
  }

  const env = {
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    HOME: home,
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_CACHE_HOME: join(home, ".cache"),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
  };

  const git = (args: readonly string[], input: string) =>
    new Promise<string>((resolve, reject) => {
      const child = execFile("git", [...args], { env }, (failure, stdout) =>
        failure === null ? resolve(stdout) : reject(failure),
      );

      child.stdin?.on("error", () => undefined);
      child.stdin?.end(input);
    });

  await run("bash", ["-c", GITHUB_SETUP_SCRIPT, "github-setup", setup.mode], { env });

  return { home, git, mode: setup.mode };
};

it.effect(
  "git in a set-up home asks the service through the helper, and asks it again once a token is rejected, signing gh in with each",
  (t) =>
    Effect.promise(async () => {
      const { home, git, mode } = await setUpHome(t, {
        url: SERVICE_URL,
        token: Redacted.make(BOX_TOKEN),
      });

      try {
        const first = await git(["credential", "fill"], GIT_ASK);
        await git(["credential", "approve"], `${first}\n`);
        const cached = await git(["credential", "fill"], GIT_ASK);
        await git(["credential", "reject"], `${cached}\n`);
        const renewed = await git(["credential", "fill"], GIT_ASK);

        assert.equal(mode, GITHUB_SETUP_MODE.HELPER);
        assert.match(first, /\npassword=fresh-1\n/u);
        assert.match(cached, /\npassword=fresh-1\n/u);
        assert.match(renewed, /\npassword=fresh-2\n/u);
        assert.equal(await readFile(join(home, "asked"), "utf8"), `${GIT_ASK.trimEnd()}\n`);
        assert.equal(
          await readFile(join(home, "gh-logins"), "utf8"),
          "ghs_launch_fixture\nfresh-1\nfresh-2\n",
        );
        await assert.rejects(access(join(home, ".config/vespin/gh-login")));
      } finally {
        await git(["credential-cache", "exit"], "").catch(() => undefined);
      }
    }),
);

it.effect(
  "git in a home set up with no service helper still gets the launch token, through gh's sign-in",
  (t) =>
    Effect.promise(async () => {
      const { git, mode } = await setUpHome(t, undefined);

      const filled = await git(["credential", "fill"], GIT_ASK);

      assert.equal(mode, GITHUB_SETUP_MODE.LOGIN);
      assert.match(filled, /\npassword=ghs_launch_fixture\n/u);
    }),
);

it.effect(
  "git reading the header file sends the App's token to GitHub, each other owner's own token to that owner, and a repository held on a member's token to the service's proxy",
  (t) =>
    Effect.promise(async () => {
      const root = await temporaryDirectory(t, "git-header-file-");
      const config = join(root, "github.gitconfig");
      const app = { kind: GITHUB_ACCESS.APP } as const;
      const proxy = { url: PROXY_URL, token: Redacted.make(PROXY_TOKEN) };

      const files = githubHeaderFiles([
        { token: Redacted.make("own_fixture"), fullName: "Acme/Relay", access: app },
        { token: Redacted.make("beta_fixture"), fullName: "Beta", access: app },
        { fullName: "Side/Held", proxy },
      ]);

      const written = files.find((file) => file.path.endsWith("github.gitconfig"))?.contents;
      assert.ok(written !== undefined);
      await writeFile(config, Redacted.value(written));

      const git = async (...args: string[]) =>
        (
          await run("git", args, {
            cwd: root,
            env: { PATH: process.env.PATH ?? "", HOME: root, GIT_CONFIG_GLOBAL: config },
          })
        ).stdout.trim();

      const headerFor = (url: string) =>
        git("config", "--get-urlmatch", "http.extraheader", `${url}.git/info/refs`);

      const basic = (token: string) =>
        `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`;

      expect([
        await headerFor("https://github.com/Acme/Relay"),
        await headerFor("https://github.com/Beta/Core"),
        await git("ls-remote", "--get-url", "https://github.com/Side/Held.git"),
        await headerFor(`${PROXY_URL}Side/Held`),
      ]).toEqual([
        basic("own_fixture"),
        basic("beta_fixture"),
        `${PROXY_URL}Side/Held.git`,
        `Authorization: Bearer ${PROXY_TOKEN}`,
      ]);
    }),
);

it.effect(
  "git reading a copy's credential file sends only the repository held on a member's token to the proxy, not an App repository whose name starts with its name",
  (t) =>
    Effect.promise(async () => {
      const root = await temporaryDirectory(t, "git-copy-file-");
      const config = join(root, "credentials.gitconfig");
      const app = { kind: GITHUB_ACCESS.APP } as const;
      const proxy = { url: PROXY_URL, token: Redacted.make(PROXY_TOKEN) };
      const names = ["Acme/Api", "Acme/Api-docs", "Acme/Api.github.io"];

      const written = cloneConfigFile([
        { fullName: "Acme/Api", proxy },
        { token: Redacted.make("docs_fixture"), fullName: "Acme/Api-docs", access: app },
        { token: Redacted.make("site_fixture"), fullName: "Acme/Api.github.io", access: app },
      ]);

      await writeFile(config, Redacted.value(written));

      const reached = await Promise.all(
        names.map(async (name) => {
          const { stdout } = await run(
            "git",
            ["ls-remote", "--get-url", `https://github.com/${name}.git`],
            {
              cwd: root,
              env: { PATH: process.env.PATH ?? "", HOME: root, GIT_CONFIG_GLOBAL: config },
            },
          );

          return stdout.trim();
        }),
      );

      expect(reached).toEqual([
        `${PROXY_URL}Acme/Api.git`,
        "https://github.com/Acme/Api-docs.git",
        "https://github.com/Acme/Api.github.io.git",
      ]);
    }),
);

const READ_TOKEN = "ghs_read_only_fixture";

const credentialServer = async (t: TestContext) => {
  const asked: { url: string | undefined; authorization: string | undefined; body: string }[] = [];

  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      asked.push({
        url: request.url,
        authorization: request.headers.authorization,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      response.end(`username=x-access-token\npassword=${READ_TOKEN}\n`);
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.onTestFinished(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();

  if (address === null || Predicate.isString(address)) {
    throw new Error("expected the credential server to bind a tcp port");
  }

  return { origin: `http://127.0.0.1:${address.port}`, asked };
};

it.effect(
  "a runner's git fetches from GitHub itself under a read-only token the service mints, pushes only through the service's proxy, and fetches a repository held on a member's token there too",
  (t) =>
    Effect.promise(async () => {
      const root = await temporaryDirectory(t, "git-runner-env-");
      const home = join(root, "home");
      const repo = join(root, "repo");
      await mkdir(home, { recursive: true });
      await mkdir(repo, { recursive: true });

      await writeFile(
        join(home, ".gitconfig"),
        '[credential "https://github.com"]\n\thelper = "!f() { echo password=ghs_write_fixture; }; f"\n',
      );

      const service = await credentialServer(t);
      const helperUrl = `${service.origin}/api/agents/git-credential`;

      const proxy = `${service.origin}/api/sandbox/git-proxy/`;

      const held = {
        fullName: "Acme/Held",
        proxy: { url: proxy, token: Redacted.make(PROXY_TOKEN) },
      };

      const env = {
        PATH: process.env.PATH ?? "",
        HOME: home,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_TERMINAL_PROMPT: "0",
        ...boxRunnerEnv({ url: helperUrl, token: Redacted.make(BOX_TOKEN) }, held.proxy, [held]),
      };

      const git = async (args: readonly string[], input = "") =>
        new Promise<string>((resolve, reject) => {
          const child = execFile("git", [...args], { env, cwd: repo }, (failure, stdout) =>
            failure === null ? resolve(stdout.trim()) : reject(failure),
          );

          child.stdin?.on("error", () => undefined);
          child.stdin?.end(input);
        });

      await git(["init", "--quiet"]);
      await git(["remote", "add", "origin", "https://github.com/Acme/Relay.git"]);
      await git(["remote", "add", "held", "https://github.com/Acme/Held.git"]);

      t.onTestFinished(() =>
        git(["credential-cache", "exit"]).then(
          () => undefined,
          () => undefined,
        ),
      );

      const filled = await git(["credential", "fill"], GIT_ASK);
      await git(["credential", "approve"], `${filled}\n`);

      expect({
        fetch: await git(["remote", "get-url", "origin"]),
        push: await git(["remote", "get-url", "--push", "origin"]),
        heldFetch: await git(["remote", "get-url", "held"]),
        heldPush: await git(["remote", "get-url", "--push", "held"]),
        proxyHeader: await git(["config", "--get", `http.${proxy}.extraheader`]),
        proxyPostBuffer: await git(["config", "--get", `http.${proxy}.postbuffer`]),
        filled,
        cached: await git(["credential", "fill"], GIT_ASK),
        asked: service.asked,
      }).toEqual({
        fetch: "https://github.com/Acme/Relay.git",
        push: `${proxy}Acme/Relay.git`,
        heldFetch: `${proxy}Acme/Held.git`,
        heldPush: `${proxy}Acme/Held.git`,
        proxyHeader: `Authorization: Bearer ${PROXY_TOKEN}`,
        proxyPostBuffer: "4565520",
        filled: [
          "protocol=https",
          "host=github.com",
          "path=Acme/Relay.git",
          "username=x-access-token",
          `password=${READ_TOKEN}`,
        ].join("\n"),
        cached: filled,
        asked: [
          {
            url: "/api/agents/git-credential?access=read",
            authorization: `Bearer ${BOX_TOKEN}`,
            body: GIT_ASK.trimEnd(),
          },
        ],
      });
    }),
);

const PLATFORM_BODY_CAP_BYTES = 64 * 1024;

it.effect(
  "a sandbox whose main fell behind the remote pushes a new branch without resending history past the platform's body cap",
  (t) =>
    Effect.promise(async () => {
      const root = await temporaryDirectory(t, "stale-push-");
      const remote = join(root, "remote.git");
      const box = join(root, "box");

      const env = {
        PATH: process.env.PATH ?? "",
        HOME: root,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_TERMINAL_PROMPT: "0",
        GIT_AUTHOR_NAME: "Agent",
        GIT_AUTHOR_EMAIL: "agent@example.invalid",
        GIT_COMMITTER_NAME: "Agent",
        GIT_COMMITTER_EMAIL: "agent@example.invalid",
      };

      const boxEnv = {
        ...env,
        ...boxRunnerEnv(
          { url: SERVICE_URL, token: Redacted.make(BOX_TOKEN) },
          { url: PROXY_URL, token: Redacted.make(PROXY_TOKEN) },
        ),
      };

      const git = (cwd: string, args: readonly string[], over = env) =>
        run("git", [...args], { cwd, env: over });

      await git(root, ["init", "--quiet", "--bare", "--initial-branch=main", remote]);

      const seed = join(root, "seed");
      await git(root, ["init", "--quiet", "--initial-branch=main", seed]);
      await writeFile(join(seed, "history.bin"), randomBytes(PLATFORM_BODY_CAP_BYTES * 4));
      await git(seed, ["add", "."]);
      await git(seed, ["commit", "--quiet", "--message", "history"]);
      await git(seed, ["push", "--quiet", remote, "main"]);
      await git(root, ["clone", "--quiet", "--single-branch", `file://${remote}`, box]);
      await git(root, [
        "--git-dir",
        remote,
        "config",
        "receive.maxInputSize",
        `${PLATFORM_BODY_CAP_BYTES}`,
      ]);
      await writeFile(join(seed, "ahead.txt"), "main moved on\n");
      await git(seed, ["add", "."]);
      await git(seed, ["commit", "--quiet", "--message", "ahead"]);
      await git(seed, ["push", "--quiet", remote, "main"]);

      await git(box, ["switch", "--quiet", "--create", "agent/stale-main"]);
      await writeFile(join(box, "work.txt"), "the agent's change\n");
      await git(box, ["add", "."]);
      await git(box, ["commit", "--quiet", "--message", "work"]);
      await git(box, ["push", "--quiet", "origin", "agent/stale-main"], boxEnv);

      const landed = await git(remote, ["rev-parse", "refs/heads/agent/stale-main"]);
      const made = await git(box, ["rev-parse", "HEAD"]);

      expect(landed.stdout).toBe(made.stdout);
    }),
);
