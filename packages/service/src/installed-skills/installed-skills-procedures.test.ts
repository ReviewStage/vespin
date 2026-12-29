import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { sessionInstalledSkills } from "@repo/database/models/installed-skill-store";
import { member as memberTable } from "@repo/database/schemas/auth";
import { personalWorkspace } from "@repo/database/schemas/personal-workspace";
import {
  asMember,
  getTestDB,
  joinWorkspace,
  openWorkspace,
  WORKSPACE_ROLE,
} from "@repo/database/testing";
import { HOSTED_API_ERROR, HOSTED_SERVICE_PATH, installedSkillPath } from "@repo/features";
import { CLIENT_HEADER, CLIENT_PLATFORM, HOSTED_API_VERSION } from "@repo/features/client-identity";
import {
  installedSkillContentSchema,
  installedSkillDiscoverAnswerSchema,
  installedSkillDraftSchema,
  installedSkillInstallAnswerSchema,
  installedSkillListAnswerSchema,
  installedSkillPreviewSchema,
  installedSkillRemovedAnswerSchema,
  SKILL_DRAFT_KIND,
  SKILL_PASTE_KIND,
} from "@repo/features/installed-skill-route-wire";
import {
  INSTALLED_SKILL_BOUNDS,
  INSTALLED_SKILL_LINK,
  INSTALLED_SKILL_REFUSAL,
  INSTALLED_SKILL_SCOPE,
  INSTALLED_SKILL_SOURCE,
  MAC_SKILL_APP,
} from "@repo/features/installed-skill-wire";
import { unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { and, eq } from "drizzle-orm";
import { Clock, type Context, Effect, Layer, Option, Result, type Schema } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { installedSkills } from "../agents/agent-runtime/skills.js";
import {
  recordingProductAnalytics,
  SERVER_EVENT,
  SERVER_SKILL_ACTION,
} from "../events/server-events.js";
import type { GitHubApp } from "../github/github-app.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import type { WebServices } from "../runtime.js";
import { readWorkspaceSkills } from "../tasks/task-skills.js";
import { sessionOfBearer } from "../testing/bearer-session.js";
import {
  connectWorkspaceGitHub,
  type FakeGitHub,
  githubReaching,
  type InstallationFixture,
  onRepositoryToken,
  openGithubUser,
  repositoryIdOf,
  type SentToGitHub,
} from "../testing/github-app-fake.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import type { Answer } from "../testing/hosted-route.js";
import { installedSkillsProcedures } from "./installed-skills-procedures.js";

const ANALYTICS = recordingProductAnalytics();

const skillChangesCounted = (userId: string) =>
  ANALYTICS.recorded
    .filter((event) => event.userId === userId && event.name === SERVER_EVENT.SKILL_CHANGE)
    .map((event) => {
      assert.equal(event.workspaceId, undefined);

      return "action" in event.properties ? event.properties.action : undefined;
    });

const ORIGIN = "https://app.test";
const SKILLS = HOSTED_SERVICE_PATH.INSTALLED_SKILLS;

type Commit = Readonly<Record<string, string>>;

interface FakeRepository {
  readonly owner: string;
  readonly name: string;
  readonly private: boolean;
  readonly branches: Map<string, string>;
  readonly commits: Map<string, Commit>;
  readonly archiveServed: boolean;
}

const sha1 = (text: string) => createHash("sha1").update(text).digest("hex");

function commitTo(repository: FakeRepository, branch: string, files: Commit): string {
  const sha = sha1(`${repository.commits.size}:${JSON.stringify(files)}`);
  repository.commits.set(sha, files);
  repository.branches.set(branch, sha);

  return sha;
}

function skillFile(name: string, description: string, body = "Do the thing."): string {
  return `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\n${body}\n`;
}

const notFound = () => Response.json({ message: "Not Found" }, { status: 404 });

function commitOf(repository: FakeRepository, ref: string): string | undefined {
  return (
    repository.branches.get(ref === "HEAD" ? "main" : ref) ??
    (repository.commits.has(ref) ? ref : undefined)
  );
}

function tarHeader(name: string, type: string, size: number): Uint8Array {
  const header = new Uint8Array(512);
  const put = (offset: number, value: string) => header.set(Buffer.from(value), offset);
  put(0, name);
  put(100, "0000644\0");
  put(124, `${size.toString(8).padStart(11, "0")}\0`);
  put(156, type);
  put(257, "ustar\0");

  return header;
}

const archives = new Map<string, Uint8Array<ArrayBuffer>>();

function archiveOf(repository: FakeRepository, sha: string): Uint8Array<ArrayBuffer> {
  const key = `${repository.owner}/${repository.name}@${sha}`;
  const made = archives.get(key);

  if (made !== undefined) return made;
  const tail = ` comment=${sha}\n`;
  let length = tail.length + 1;

  while (String(length).length + tail.length !== length)
    length = String(length).length + tail.length;

  const entries: [string, string, string][] = [
    ["pax_global_header", "g", `${length}${tail}`],
    [`${repository.name}-${sha}/`, "5", ""],
    ...Object.entries(repository.commits.get(sha) ?? {}).map(
      ([path, content]): [string, string, string] => [
        `${repository.name}-${sha}/${path}`,
        "0",
        content,
      ],
    ),
  ];

  const blocks = entries.flatMap(([name, type, content]) => {
    const body = Buffer.from(content);

    return [
      tarHeader(name, type, body.byteLength),
      body,
      new Uint8Array((512 - (body.byteLength % 512)) % 512),
    ];
  });

  const archive = new Uint8Array(
    gzipSync(Buffer.concat([...blocks, new Uint8Array(1024)]), { level: 1 }),
  );

  archives.set(key, archive);

  return archive;
}

function foldersOf(repository: FakeRepository, sha: string, folder: string): Response {
  const names = Object.keys(repository.commits.get(sha) ?? {}).flatMap((path) =>
    path.startsWith(`${folder}/`) ? [path.slice(folder.length + 1).split("/")[0] ?? ""] : [],
  );

  const tree = [...new Set(names)].map((path) => ({ path, type: "tree", mode: "040000" }));

  return tree.length === 0 ? notFound() : Response.json({ sha, tree, truncated: false });
}

function treeOf(repository: FakeRepository, treeSha: string, recursive: boolean): Response {
  const [sha = "", folder = ""] = treeSha.split(":");

  if (!recursive) return foldersOf(repository, sha, folder);
  const files = Object.entries(repository.commits.get(sha) ?? {});

  const tree = files.flatMap(([path, text]) =>
    path.startsWith(`${folder}/`)
      ? [
          {
            path: path.slice(folder.length + 1),
            type: "blob",
            mode: "100644",
            size: Buffer.byteLength(text),
          },
        ]
      : [],
  );

  return tree.length === 0 ? notFound() : Response.json({ sha, tree, truncated: false });
}

function repositoryScript(repository: FakeRepository) {
  return (sent: SentToGitHub): Response | undefined => {
    const url = new URL(sent.url);
    const codeload = `/${repository.owner}/${repository.name}/tar.gz/`;

    if (url.host === "codeload.github.com" && url.pathname.startsWith(codeload)) {
      const sha = commitOf(repository, decodeURIComponent(url.pathname.slice(codeload.length)));

      if (repository.private || sha === undefined) return notFound();

      return repository.archiveServed
        ? new Response(archiveOf(repository, sha))
        : new Response(null, { status: 503 });
    }

    const base = `/repos/${repository.owner}/${repository.name}`;

    if (!url.pathname.startsWith(base)) return undefined;

    const reached = !repository.private || onRepositoryToken(sent);

    if (!reached) return notFound();
    const rest = url.pathname.slice(base.length);

    if (rest === "") {
      return Response.json({
        id: repositoryIdOf(repository),
        name: repository.name,
        full_name: `${repository.owner}/${repository.name}`,
        owner: { login: repository.owner },
        default_branch: "main",
        private: repository.private,
        updated_at: null,
      });
    }

    const head = /^\/git\/ref\/heads\/(.+)$/u.exec(decodeURIComponent(rest));

    if (head !== null) {
      const sha = repository.branches.get(head[1] ?? "");

      return sha === undefined ? notFound() : Response.json({ object: { type: "commit", sha } });
    }

    const tree = /^\/git\/trees\/(.+)$/u.exec(rest);

    if (tree !== null)
      return treeOf(
        repository,
        decodeURIComponent(tree[1] ?? ""),
        url.searchParams.has("recursive"),
      );

    const contents = /^\/contents\/(.+)$/u.exec(rest);

    if (contents !== null) {
      const text = repository.commits.get(url.searchParams.get("ref") ?? "")?.[
        decodeURIComponent(contents[1] ?? "")
      ];

      return text === undefined
        ? notFound()
        : Response.json({
            type: "file",
            size: Buffer.byteLength(text),
            encoding: "base64",
            content: Buffer.from(text).toString("base64"),
          });
    }

    const tarball = /^\/tarball\/(.+)$/u.exec(rest);

    const sha =
      tarball === null ? undefined : commitOf(repository, decodeURIComponent(tarball[1] ?? ""));

    if (sha === undefined) return notFound();

    return repository.archiveServed
      ? new Response(archiveOf(repository, sha))
      : new Response(null, { status: 503 });
  };
}

function fakeRepository(
  owner: string,
  name: string,
  isPrivate = false,
  archiveServed = true,
): FakeRepository {
  return {
    owner,
    name,
    private: isPrivate,
    branches: new Map(),
    commits: new Map(),
    archiveServed,
  };
}

let installationsMade = 0;

function installationFor(repository: FakeRepository): InstallationFixture {
  installationsMade += 1;

  return {
    id: 9_000 + installationsMade,
    login: repository.owner,
    accountId: 90_000 + installationsMade,
    repositories: [{ owner: repository.owner, name: repository.name, private: repository.private }],
  };
}

const routes = (github: FakeGitHub) =>
  Effect.gen(function* () {
    const services = yield* Effect.context<
      DatabaseServices | GitHubApp | HttpClient.HttpClient
    >().pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
          Layer.succeed(Database, yield* Database),
          Layer.succeed(Clock.Clock, yield* Clock.Clock),
          ANALYTICS.layer,
          github.layer,
        ),
      ),
    );

    // SAFETY: the procedures yield the database, the clock, GitHub, and its HTTP client alone, which is all this provides of the web runtime's services.
    const webServices = services as Context.Context<WebServices>;

    const handle = hostedFetchAsClient({
      installedSkills: installedSkillsProcedures({
        resolveUserId: sessionOfBearer,
      }),
    });

    return (
      path: string,
      userId: string,
      init: { method?: string; body?: unknown; apiVersion?: number } = {},
    ) =>
      Effect.gen(function* () {
        const sent = init.body === undefined ? undefined : JSON.stringify(init.body);

        const response = yield* Effect.promise(() =>
          handle(
            new Request(`${ORIGIN}${path}`, {
              method: init.method ?? "GET",
              headers: {
                "content-type": "application/json",
                authorization: `Bearer ${userId}`,
                ...(init.apiVersion === undefined
                  ? undefined
                  : {
                      [CLIENT_HEADER.CLIENT]: `${CLIENT_PLATFORM.DESKTOP}/0.69.0`,
                      [CLIENT_HEADER.API_VERSION]: String(init.apiVersion),
                    }),
              },
              ...(sent === undefined ? undefined : { body: sent }),
            }),
            webServices,
          ),
        );

        const text = yield* Effect.promise(() => response.text());
        // SAFETY: the router answers JSON; the test reads it as the wire value it is.
        const body = (text.length === 0 ? text : JSON.parse(text)) as WireBoundaryInput;

        return { status: response.status, body } satisfies Answer;
      });
  });

function readAnswer<S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  status: number,
  answer: Answer,
): S["Type"] {
  assert.equal(answer.status, status, JSON.stringify(answer.body));
  const read = readEither(schema)(unparsedWire(answer.body));

  if (Result.isFailure(read)) assert.fail(`not the answer: ${JSON.stringify(answer.body)}`);

  return read.success;
}

const install = (body: Readonly<Record<string, WireBoundaryInput>>) => ({ method: "POST", body });

const preview = (workspaceId: string, text: string) => ({
  method: "POST",
  body: { workspaceId, text },
});

function sourcePreview(answer: Answer) {
  const previewed = readAnswer(installedSkillPreviewSchema, HOSTED_HTTP_STATUS.OK, answer);

  if (previewed.kind !== SKILL_PASTE_KIND.SOURCE) assert.fail(`not a source: ${previewed.kind}`);

  return previewed;
}

const FAKE_GITHUB_TOKEN = ["gh", "p_", "x".repeat(36)].join("");

const storedText = (userId: string, id: string, path: string) =>
  Effect.map(
    asMember(userId, (db) => sessionInstalledSkills(db, null)),
    (skills) => {
      const file = skills.find((one) => one.id === id)?.files.find((one) => one.path === path);

      return file === undefined ? undefined : new TextDecoder().decode(file.bytes);
    },
  );

const loadedBy = (github: FakeGitHub, userId: string, workspaceId: string) =>
  Effect.gen(function* () {
    const { skills } = yield* Effect.map(
      readWorkspaceSkills(workspaceId, null, userId, true),
      (answer) => ("skills" in answer ? answer.skills : assert.fail(answer.refusal)),
    );

    const loaded = yield* installedSkills(
      { userId, conversationId: "words" },
      Effect.succeed(Option.some(workspaceId)),
    );

    assert.deepEqual(
      skills.map(({ name, description }) => ({ name, description })),
      loaded.map(({ name, description }) => ({ name, description })),
      "the picker offers what a turn loads",
    );

    return loaded.map(({ name, markdown }) => ({ name, body: markdown.split("\n").at(-1) }));
  }).pipe(Effect.provide(github.layer));

it.layer(getTestDB())("the installed skills routes", (it) => {
  it.effect(
    "a private repository is read on the workspace's installation, and is out of reach of a workspace without one",
    () =>
      Effect.gen(function* () {
        const vault = fakeRepository("acme", "vault", true);
        commitTo(vault, "main", { "SKILL.md": skillFile("vault", "The vault's one skill.") });
        const installation = installationFor(vault);
        const owner = yield* openGithubUser();
        const connected = yield* openWorkspace(owner);
        yield* connectWorkspaceGitHub(connected, installation);
        const bare = yield* openWorkspace(owner);

        const ask = yield* routes(
          githubReaching([installation], undefined, {}, repositoryScript(vault)),
        );

        const paste = "https://github.com/acme/vault";

        const reached = sourcePreview(
          yield* ask(`${SKILLS}/preview`, owner, preview(connected, paste)),
        );

        assert.equal(reached.ref, "main");
        assert.deepEqual(
          reached.skills.map(({ name, path, selected }) => ({ name, path, selected })),
          [{ name: "vault", path: "", selected: true }],
        );
        const unreached = { error: HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE };
        assert.deepEqual(yield* ask(`${SKILLS}/preview`, owner, preview(bare, paste)), {
          status: HOSTED_HTTP_STATUS.FORBIDDEN,
          body: unreached,
        });
        const strangers = yield* openGithubUser();
        const notMember = yield* ask(`${SKILLS}/preview`, strangers, preview(connected, paste));
        assert.equal(notMember.status, HOSTED_HTTP_STATUS.NOT_FOUND);
        assert.deepEqual(
          yield* ask(`${SKILLS}/preview`, owner, preview(connected, `${paste}/tree/nowhere`)),
          { status: HOSTED_HTTP_STATUS.FORBIDDEN, body: unreached },
        );
      }),
  );

  it.effect(
    "a repository whose archive passes 16 MB previews every skill in it and installs one",
    () =>
      Effect.gen(function* () {
        const studio = fakeRepository("acme", "studio");
        const motion = skillFile("motion", "Moves things on screen.");
        commitTo(studio, "main", {
          "assets/render.bin": randomBytes(17 * 1024 * 1024).toString("base64"),
          "skills/motion/SKILL.md": motion,
          "skills/motion/references/easing.md": "Ease out.",
          "skills/figma/SKILL.md": skillFile("figma", "Reads a design."),
        });
        const owner = yield* openGithubUser();
        const workspace = yield* openWorkspace(owner);
        const ask = yield* routes(githubReaching([], undefined, {}, repositoryScript(studio)));
        const whole = "https://github.com/acme/studio";

        const previewed = sourcePreview(
          yield* ask(`${SKILLS}/preview`, owner, preview(workspace, whole)),
        );

        assert.deepEqual(
          previewed.skills.map(({ name, path, fileCount, bytes }) => ({
            name,
            path,
            fileCount,
            bytes,
          })),
          [
            {
              name: "figma",
              path: "skills/figma",
              fileCount: 1,
              bytes: Buffer.byteLength(skillFile("figma", "Reads a design.")),
            },
            {
              name: "motion",
              path: "skills/motion",
              fileCount: 2,
              bytes: Buffer.byteLength(motion) + Buffer.byteLength("Ease out."),
            },
          ],
        );

        const [made] = readAnswer(
          installedSkillInstallAnswerSchema,
          201,
          yield* ask(
            SKILLS,
            owner,
            install({
              workspaceId: workspace,
              scope: INSTALLED_SKILL_SCOPE.PERSONAL,
              text: whole,
              skills: ["motion"],
            }),
          ),
        ).skills;

        assert.ok(made);
        assert.equal(yield* storedText(owner, made.id, "SKILL.md"), motion);
      }),
  );

  it.effect(
    "a skill's folder previews and installs from GitHub's API alone, while a link to the whole repository still needs its archive",
    () =>
      Effect.gen(function* () {
        const reel = fakeRepository("acme", "reel", false, false);
        const motion = skillFile("motion", "Moves things on screen.");
        commitTo(reel, "main", {
          "skills/motion/SKILL.md": motion,
          "skills/motion/references/easing.md": "Ease out.",
          "skills/figma/SKILL.md": skillFile("figma", "Reads a design."),
        });
        const owner = yield* openGithubUser();
        const workspace = yield* openWorkspace(owner);
        const ask = yield* routes(githubReaching([], undefined, {}, repositoryScript(reel)));
        const folder = "https://github.com/acme/reel/tree/main/skills/motion";

        const previewed = sourcePreview(
          yield* ask(`${SKILLS}/preview`, owner, preview(workspace, folder)),
        );

        assert.deepEqual(
          previewed.skills.map(({ name, path, fileCount }) => ({ name, path, fileCount })),
          [{ name: "motion", path: "skills/motion", fileCount: 2 }],
        );
        assert.equal(previewed.sha, reel.branches.get("main"));

        const [made] = readAnswer(
          installedSkillInstallAnswerSchema,
          201,
          yield* ask(
            SKILLS,
            owner,
            install({
              workspaceId: workspace,
              scope: INSTALLED_SKILL_SCOPE.PERSONAL,
              text: folder,
              skills: ["motion"],
            }),
          ),
        ).skills;

        assert.ok(made);
        assert.equal(yield* storedText(owner, made.id, "SKILL.md"), motion);

        assert.deepEqual(
          sourcePreview(
            yield* ask(`${SKILLS}/preview`, owner, preview(workspace, "acme/reel/skills/motion")),
          ).skills.map(({ name }) => name),
          ["motion"],
        );
        assert.deepEqual(
          (yield* ask(
            `${SKILLS}/preview`,
            owner,
            preview(workspace, "https://github.com/acme/reel"),
          )).body,
          { error: HOSTED_API_ERROR.GITHUB_UNANSWERED },
        );
      }),
  );

  it.effect(
    "a draft of a paste naming several skills offers only those to pick from, and fills the one it names that the repository holds",
    () =>
      Effect.gen(function* () {
        const kit = fakeRepository("acme", "kit");
        commitTo(kit, "main", {
          "skills/grill-me/SKILL.md": skillFile("grill-me", "Grill me."),
          "skills/grilling/SKILL.md": skillFile("grilling", "Grill a plan."),
          "skills/review/SKILL.md": skillFile("review", "Review a pull request."),
        });
        const solo = fakeRepository("acme", "solo");
        commitTo(solo, "main", { "SKILL.md": skillFile("solo", "The one skill.") });
        const owner = yield* openGithubUser();
        const workspace = yield* openWorkspace(owner);
        const kitScript = repositoryScript(kit);
        const soloScript = repositoryScript(solo);

        const ask = yield* routes(
          githubReaching([], undefined, {}, (sent) => kitScript(sent) ?? soloScript(sent)),
        );

        const drafted = (text: string) =>
          Effect.map(ask(`${SKILLS}/draft`, owner, preview(workspace, text)), (answer) =>
            readAnswer(installedSkillDraftSchema, HOSTED_HTTP_STATUS.OK, answer),
          );

        const several = yield* drafted("npx skills add acme/kit --skill grill-me --skill grilling");
        assert.deepEqual(
          several.kind === SKILL_DRAFT_KIND.CHOOSE
            ? several.skills.map(({ name }) => name)
            : several,
          ["grill-me", "grilling"],
        );

        const one = yield* drafted("npx skills add acme/kit --skill review --skill missing");
        assert.deepEqual(one.kind === SKILL_DRAFT_KIND.DRAFT ? one.form.name : one, "review");

        const other = yield* drafted("npx skills add acme/solo --skill missing");
        assert.deepEqual(
          other.kind === SKILL_DRAFT_KIND.CHOOSE ? other.skills.map(({ name }) => name) : other,
          ["solo"],
        );
      }),
  );

  it.effect("a drafted skill keeps its invocation line in the frontmatter", () =>
    Effect.gen(function* () {
      const owner = yield* openGithubUser();
      const workspace = yield* openWorkspace(owner);
      const ask = yield* routes(githubReaching([]));

      const text =
        "---\nname: deploy\ndescription: Deploys.\ndisable-model-invocation: true\n---\n\nRun it.";

      const drafted = (apiVersion: number) =>
        Effect.map(
          ask(`${SKILLS}/draft`, owner, { ...preview(workspace, text), apiVersion }),
          (answer) => {
            const draft = readAnswer(installedSkillDraftSchema, HOSTED_HTTP_STATUS.OK, answer);

            return draft.kind === SKILL_DRAFT_KIND.DRAFT ? draft.form : draft;
          },
        );

      const form = { name: "deploy", description: "Deploys.", instructions: "Run it." };
      assert.deepEqual(yield* drafted(HOSTED_API_VERSION), {
        ...form,
        frontmatter: "disable-model-invocation: true",
      });
    }),
  );

  it.effect(
    "pasted text installs under the name and description given, written into its frontmatter, and text carrying a credential is refused",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const workspace = yield* openWorkspace(owner);
        const ask = yield* routes(githubReaching([]));

        const installText = (body: Readonly<Record<string, WireBoundaryInput>>) =>
          ask(
            SKILLS,
            owner,
            install({ workspaceId: workspace, scope: INSTALLED_SKILL_SCOPE.PERSONAL, ...body }),
          );

        const madeText = (body: Readonly<Record<string, WireBoundaryInput>>) =>
          Effect.gen(function* () {
            const [made] = readAnswer(
              installedSkillInstallAnswerSchema,
              201,
              yield* installText(body),
            ).skills;

            assert.ok(made);

            return { made, stored: yield* storedText(owner, made.id, "SKILL.md") };
          });

        const bare = "# My PR style\n\nLead with the change a user sees.";

        assert.deepEqual(
          readAnswer(
            installedSkillPreviewSchema,
            HOSTED_HTTP_STATUS.OK,
            yield* ask(`${SKILLS}/preview`, owner, preview(workspace, skillFile("tidy", "Tidy."))),
          ),
          {
            kind: SKILL_PASTE_KIND.TEXT,
            name: "tidy",
            description: "Tidy.",
            bytes: Buffer.byteLength(skillFile("tidy", "Tidy.").trim()),
            problems: [],
          },
        );
        assert.deepEqual((yield* installText({ text: bare })).body, {
          error: HOSTED_API_ERROR.SKILL_FILES_REFUSED,
          skillRefusal: INSTALLED_SKILL_REFUSAL.SKILL_FILE_INVALID,
        });

        const description = 'How PRs are written: "short", then the why.';
        const written = yield* madeText({ text: bare, name: "pr-style", description });
        assert.deepEqual(
          { name: written.made.name, description: written.made.description },
          { name: "pr-style", description },
        );
        assert.equal(
          written.stored,
          `---\nname: "pr-style"\ndescription: ${JSON.stringify(description)}\n---\n\n${bare}`,
        );

        const declared =
          "---\nname: declared\nuser-invocable: false\ndescription: >\n  Says its\n  own name.\n---\n\nBody.";

        const renamed = yield* madeText({ text: declared, name: "renamed" });
        assert.equal(renamed.made.userInvocable, false);
        assert.equal(
          renamed.stored,
          '---\nname: "renamed"\ndescription: "Says its own name."\nuser-invocable: false\n---\n\nBody.',
        );

        const leaky = skillFile("leaky", "Calls the API.", `export TOKEN=${FAKE_GITHUB_TOKEN}`);
        assert.deepEqual(yield* installText({ text: leaky }), {
          status: HOSTED_HTTP_STATUS.CONFLICT,
          body: {
            error: HOSTED_API_ERROR.SKILL_FILES_REFUSED,
            skillName: "leaky",
            skillRefusal: INSTALLED_SKILL_REFUSAL.CREDENTIAL,
          },
        });
      }),
  );

  it.effect(
    "any member installs a workspace skill, which its installer and the owners and admins remove, every member reads, a personal workspace refuses, and strangers never see",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const admin = yield* openGithubUser();
        const member = yield* openGithubUser();
        const peer = yield* openGithubUser();
        const stranger = yield* openGithubUser();
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, admin, WORKSPACE_ROLE.ADMIN);
        yield* joinWorkspace(workspace, member, WORKSPACE_ROLE.MEMBER);
        yield* joinWorkspace(workspace, peer, WORKSPACE_ROLE.MEMBER);
        const personal = yield* openWorkspace(owner);
        yield* Database.use((db) =>
          db
            .insert(personalWorkspace)
            .values({ userId: owner, organizationId: personal, createdAt: new Date(0) }),
        );
        const ask = yield* routes(githubReaching([]));

        const shared = (by: string, workspaceId: string, name: string) =>
          ask(
            SKILLS,
            by,
            install({
              workspaceId,
              scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
              text: skillFile(name, "Shared with everyone."),
            }),
          );

        const installedBy = (by: string, name: string) =>
          Effect.map(shared(by, workspace, name), (answer) => {
            const [made] = readAnswer(installedSkillInstallAnswerSchema, 201, answer).skills;
            assert.ok(made);

            return made;
          });

        assert.equal(
          (yield* shared(owner, personal, "mine")).status,
          HOSTED_HTTP_STATUS.BAD_REQUEST,
        );
        assert.equal(
          (yield* shared(stranger, workspace, "nope")).status,
          HOSTED_HTTP_STATUS.NOT_FOUND,
        );
        const team = yield* installedBy(admin, "team-style");
        const notes = yield* installedBy(member, "member-notes");
        assert.deepEqual(
          [team, notes].map(({ workspaceId, installedBy }) => ({ workspaceId, installedBy })),
          [
            { workspaceId: workspace, installedBy: admin },
            { workspaceId: workspace, installedBy: member },
          ],
        );

        const seenBy = (userId: string) =>
          Effect.map(ask(`${SKILLS}?workspaceId=${workspace}`, userId), (answer) =>
            readAnswer(installedSkillListAnswerSchema, HOSTED_HTTP_STATUS.OK, answer).skills.map(
              ({ name, manageable }) => ({ name, manageable }),
            ),
          );

        assert.deepEqual(yield* seenBy(member), [
          { name: "member-notes", manageable: true },
          { name: "team-style", manageable: false },
        ]);
        assert.deepEqual(yield* seenBy(peer), [
          { name: "member-notes", manageable: false },
          { name: "team-style", manageable: false },
        ]);
        assert.deepEqual(yield* seenBy(owner), [
          { name: "member-notes", manageable: true },
          { name: "team-style", manageable: true },
        ]);
        assert.equal(
          (yield* ask(`${SKILLS}?workspaceId=${workspace}`, stranger)).status,
          HOSTED_HTTP_STATUS.NOT_FOUND,
        );

        const removing = (userId: string, id: string) =>
          ask(installedSkillPath(id), userId, { method: "DELETE" });

        assert.equal((yield* removing(peer, notes.id)).status, HOSTED_HTTP_STATUS.FORBIDDEN);

        const removed = readAnswer(
          installedSkillRemovedAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* removing(admin, notes.id),
        );

        assert.equal(removed.id, notes.id);
        assert.deepEqual(yield* seenBy(peer), [{ name: "team-style", manageable: false }]);
        assert.equal(
          (yield* ask(installedSkillPath("not-a-uuid"), owner, { method: "DELETE" })).status,
          HOSTED_HTTP_STATUS.NOT_FOUND,
        );
        assert.deepEqual(skillChangesCounted(member), [SERVER_SKILL_ACTION.INSTALL]);
        assert.deepEqual(skillChangesCounted(admin), [
          SERVER_SKILL_ACTION.INSTALL,
          SERVER_SKILL_ACTION.REMOVE,
        ]);
        assert.deepEqual(skillChangesCounted(peer), []);
      }),
  );

  it.effect(
    "a read answers a skill's SKILL.md and every file's size to whoever may list it, and nothing to anyone else",
    () =>
      Effect.gen(function* () {
        const kit = fakeRepository("acme", "readable");
        commitTo(kit, "main", {
          "skills/review/SKILL.md": skillFile("review", "Review a pull request."),
          "skills/review/scripts/check.sh": "echo check",
        });
        const owner = yield* openGithubUser();
        const teammate = yield* openGithubUser();
        const stranger = yield* openGithubUser();
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate, WORKSPACE_ROLE.MEMBER);
        const ask = yield* routes(githubReaching([], undefined, {}, repositoryScript(kit)));

        const installedAs = (scope: string, text: string, skills?: readonly string[]) =>
          Effect.map(
            ask(SKILLS, owner, install({ workspaceId: workspace, scope, text, skills })),
            (answer) => {
              const [made] = readAnswer(installedSkillInstallAnswerSchema, 201, answer).skills;
              assert.ok(made);

              return made.id;
            },
          );

        const own = yield* installedAs(INSTALLED_SKILL_SCOPE.PERSONAL, "acme/readable", ["review"]);

        const team = yield* installedAs(
          INSTALLED_SKILL_SCOPE.WORKSPACE,
          skillFile("team-style", "Shared with everyone."),
        );

        const read = (userId: string, id: string) => ask(installedSkillPath(id), userId);

        assert.deepEqual(
          readAnswer(installedSkillContentSchema, HOSTED_HTTP_STATUS.OK, yield* read(owner, own)),
          {
            id: own,
            skillFile: skillFile("review", "Review a pull request."),
            files: [
              {
                path: "SKILL.md",
                bytes: Buffer.byteLength(skillFile("review", "Review a pull request.")),
              },
            ],
          },
        );
        assert.equal(
          readAnswer(
            installedSkillContentSchema,
            HOSTED_HTTP_STATUS.OK,
            yield* read(teammate, team),
          ).skillFile.trimEnd(),
          skillFile("team-style", "Shared with everyone.").trimEnd(),
          "a member reads a workspace skill they did not install",
        );
        assert.equal((yield* read(teammate, own)).status, HOSTED_HTTP_STATUS.NOT_FOUND);
        assert.equal((yield* read(stranger, team)).status, HOSTED_HTTP_STATUS.NOT_FOUND);
        assert.equal((yield* read(owner, "not-a-uuid")).status, HOSTED_HTTP_STATUS.NOT_FOUND);
      }),
  );

  it.effect(
    "a skill's folder from a Mac installs its SKILL.md alone with where it was read, and a name already held, a folder past the bound, or one carrying a credential is refused",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const workspace = yield* openWorkspace(owner);
        const ask = yield* routes(githubReaching([]));
        const base64 = (text: string) => Buffer.from(text).toString("base64");
        const notes = skillFile("release-notes", "Drafts release notes.");

        const importFolder = (files: Readonly<Record<string, string>>) =>
          ask(
            `${SKILLS}/import`,
            owner,
            install({
              workspaceId: workspace,
              scope: INSTALLED_SKILL_SCOPE.PERSONAL,
              mac: { app: MAC_SKILL_APP.CLAUDE_CODE, folder: "~/.claude/skills/release-notes" },
              files: Object.entries(files).map(([path, text]) => ({ path, base64: base64(text) })),
            }),
          );

        const folder = { "SKILL.md": notes, "scripts/tags.sh": "git tag --list" };

        const [first] = readAnswer(
          installedSkillInstallAnswerSchema,
          201,
          yield* importFolder(folder),
        ).skills;

        assert.ok(first);
        assert.deepEqual(
          { name: first.name, source: first.source },
          {
            name: "release-notes",
            source: {
              type: INSTALLED_SKILL_SOURCE.TEXT,
              mac: { app: MAC_SKILL_APP.CLAUDE_CODE, folder: "~/.claude/skills/release-notes" },
            },
          },
        );
        assert.equal(yield* storedText(owner, first.id, "SKILL.md"), notes);
        assert.equal(yield* storedText(owner, first.id, "scripts/tags.sh"), undefined);

        assert.deepEqual((yield* importFolder(folder)).body, {
          error: HOSTED_API_ERROR.SKILL_NAME_TAKEN,
          skillName: "release-notes",
        });

        const half = "x".repeat(INSTALLED_SKILL_BOUNDS.MAX_IMPORT_BYTES / 2);
        assert.deepEqual(
          (yield* importFolder({ "SKILL.md": notes, "a.txt": half, "b.txt": half })).body,
          {
            error: HOSTED_API_ERROR.SKILL_FILES_REFUSED,
            skillName: "release-notes",
            skillRefusal: INSTALLED_SKILL_REFUSAL.TOO_LARGE,
          },
        );
        assert.deepEqual(
          (yield* importFolder({ "SKILL.md": notes, "env.sh": `TOKEN=${FAKE_GITHUB_TOKEN}` })).body,
          {
            error: HOSTED_API_ERROR.SKILL_FILES_REFUSED,
            skillName: "release-notes",
            skillRefusal: INSTALLED_SKILL_REFUSAL.CREDENTIAL,
          },
        );

        for (const climbing of ["../escape.sh", "a\n/../escape.sh"]) {
          assert.equal(
            (yield* importFolder({ "SKILL.md": notes, [climbing]: "rm" })).status,
            HOSTED_HTTP_STATUS.BAD_REQUEST,
            JSON.stringify(climbing),
          );
        }
      }),
  );

  it.effect(
    "a linked skill follows its repository's default branch, keeps its last copy while GitHub is down, and is left out while it is gone",
    () =>
      Effect.gen(function* () {
        const path = ".agents/skills/release";
        const relay = fakeRepository("link-org", "relay", true);

        const first = commitTo(relay, "main", {
          [`${path}/SKILL.md`]: skillFile("release", "Ships it.", "One."),
          ".claude/skills/triage/SKILL.md": skillFile("triage", "Sorts it."),
        });

        const installation = installationFor(relay);
        const owner = yield* openGithubUser();
        const member = yield* openGithubUser();
        const outsider = yield* openGithubUser();
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, member, WORKSPACE_ROLE.MEMBER);
        const elsewhere = yield* openWorkspace(outsider);
        yield* connectWorkspaceGitHub(workspace, installation);
        let down = false;
        const script = repositoryScript(relay);

        const github = githubReaching([installation], undefined, {}, (sent) =>
          down && sent.url.includes("/git/ref/")
            ? new Response("{}", { status: 503 })
            : script(sent),
        );

        const ask = yield* routes(github);
        const place = { workspaceId: workspace, scope: INSTALLED_SKILL_SCOPE.WORKSPACE };
        const named = { ...place, repository: "link-org/relay" };

        const discovered = readAnswer(
          installedSkillDiscoverAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(`${SKILLS}/discover`, member, install(named)),
        );

        assert.deepEqual(discovered, {
          repository: "link-org/relay",
          branch: "main",
          sha: first,
          skills: [
            { name: "release", description: "Ships it.", path },
            { name: "triage", description: "Sorts it.", path: ".claude/skills/triage" },
          ],
        });

        for (const [action, extra] of [
          ["discover", {}],
          ["link", { paths: [path] }],
        ] as const) {
          assert.equal(
            (yield* ask(`${SKILLS}/${action}`, outsider, install({ ...named, ...extra }))).status,
            HOSTED_HTTP_STATUS.NOT_FOUND,
          );

          const unconnected = yield* ask(
            `${SKILLS}/${action}`,
            outsider,
            install({ ...named, ...extra, workspaceId: elsewhere }),
          );

          assert.notEqual(unconnected.status, HOSTED_HTTP_STATUS.OK);
          assert.notEqual(unconnected.status, 201);
        }

        const absent = yield* ask(
          `${SKILLS}/link`,
          member,
          install({ ...named, paths: [path, ".agents/skills/none"] }),
        );

        assert.equal(absent.status, HOSTED_HTTP_STATUS.CONFLICT);
        assert.deepEqual(yield* loadedBy(github, member, workspace), []);

        const [linked] = readAnswer(
          installedSkillInstallAnswerSchema,
          201,
          yield* ask(`${SKILLS}/link`, member, install({ ...named, paths: [path] })),
        ).skills;

        const source = {
          type: INSTALLED_SKILL_SOURCE.GITHUB,
          owner: "link-org",
          repo: "relay",
          path,
          ref: "main",
        };

        assert.deepEqual(linked?.source, {
          ...source,
          sha: first,
          link: INSTALLED_SKILL_LINK.LIVE,
        });

        const listedSource = Effect.map(
          ask(`${SKILLS}?workspaceId=${workspace}`, owner),
          (answer) =>
            readAnswer(installedSkillListAnswerSchema, HOSTED_HTTP_STATUS.OK, answer).skills.map(
              (skill) => skill.source,
            ),
        );

        const second = commitTo(relay, "main", {
          [`${path}/SKILL.md`]: skillFile("release", "Ships it well.", "Two."),
        });

        assert.deepEqual(yield* loadedBy(github, owner, workspace), [
          { name: "release", body: "One." },
        ]);
        yield* TestClock.adjust("2 minutes");
        assert.deepEqual(yield* loadedBy(github, owner, workspace), [
          { name: "release", body: "Two." },
        ]);
        assert.deepEqual(yield* listedSource, [
          { ...source, sha: second, link: INSTALLED_SKILL_LINK.LIVE },
        ]);
        assert.deepEqual(yield* loadedBy(github, outsider, workspace), []);

        commitTo(relay, "main", { "README.md": "Nothing here." });
        down = true;
        yield* TestClock.adjust("2 minutes");
        assert.deepEqual(yield* loadedBy(github, owner, workspace), [
          { name: "release", body: "Two." },
        ]);

        down = false;
        yield* TestClock.adjust("2 minutes");
        assert.deepEqual(yield* loadedBy(github, owner, workspace), []);
        assert.deepEqual(yield* listedSource, [
          { ...source, sha: second, link: INSTALLED_SKILL_LINK.MISSING },
        ]);

        commitTo(relay, "main", {
          [`${path}/SKILL.md`]: skillFile("release", "Ships it again.", "Three."),
        });
        yield* TestClock.adjust("2 minutes");
        assert.deepEqual(yield* loadedBy(github, owner, workspace), [
          { name: "release", body: "Three." },
        ]);
      }),
  );

  it.effect(
    "a personal link is its owner's alone, loads in every workspace they are in, and stops once they leave the one it is read through",
    () =>
      Effect.gen(function* () {
        const path = ".claude/skills/review";
        const vault = fakeRepository("personal-link-org", "vault", true);
        commitTo(vault, "main", { [`${path}/SKILL.md`]: skillFile("review", "Reads it.", "One.") });
        const installation = installationFor(vault);
        const boss = yield* openGithubUser();
        const linker = yield* openGithubUser();
        const workspace = yield* openWorkspace(boss);
        yield* joinWorkspace(workspace, linker, WORKSPACE_ROLE.MEMBER);
        yield* connectWorkspaceGitHub(workspace, installation);
        const own = yield* openWorkspace(linker);
        const github = githubReaching([installation], undefined, {}, repositoryScript(vault));
        const ask = yield* routes(github);

        const answer = yield* ask(
          `${SKILLS}/link`,
          linker,
          install({
            workspaceId: workspace,
            scope: INSTALLED_SKILL_SCOPE.PERSONAL,
            repository: "personal-link-org/vault",
            paths: [path],
          }),
        );

        assert.equal(answer.status, 201, JSON.stringify(answer.body));
        assert.deepEqual(yield* loadedBy(github, boss, workspace), []);

        commitTo(vault, "main", { [`${path}/SKILL.md`]: skillFile("review", "Reads it.", "Two.") });
        yield* TestClock.adjust("2 minutes");
        assert.deepEqual(yield* loadedBy(github, linker, own), [{ name: "review", body: "Two." }]);

        yield* Database.use((db) =>
          db
            .delete(memberTable)
            .where(and(eq(memberTable.userId, linker), eq(memberTable.organizationId, workspace))),
        );
        yield* TestClock.adjust("2 minutes");
        assert.deepEqual(yield* loadedBy(github, linker, own), []);
      }),
  );
});
