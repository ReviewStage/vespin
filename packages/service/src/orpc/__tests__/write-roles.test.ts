import { expect, it, vi } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { member } from "@repo/database/schemas/auth";
import type { TestTenant } from "@repo/database/testing";
import { WORKSPACE_ROLE, type WorkspaceRole } from "@repo/features/workspace-wire";
import { WORKSPACE_EXPERIMENT_LIST } from "@repo/settings";
import type { UnparsedWireValue } from "@repo/wire";
import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../../http/http.js";
import {
  IsolationTenants,
  isolationTenants,
  openCaller,
  storedRows,
} from "../../testing/isolation-tenants.js";

type Path = readonly [resource: string, procedure: string];

type Gated = readonly [path: Path, input: (tenant: TestTenant) => UnparsedWireValue];

const SECRET_VALUE = "plain-words-of-a-secret";

const ACTION = { label: "Dev", command: "pnpm dev" };

const MANAGED: readonly Gated[] = [
  [["workspaces", "rename"], () => ({ name: "Renamed" })],
  [["workspaces", "setPhoto"], () => ({ photo: null })],
  [["workspaces", "setPullRequestFooter"], () => ({ on: false })],
  [["workspaces", "setExperiment"], () => ({ experiment: WORKSPACE_EXPERIMENT_LIST[0], on: true })],
  [["workspaces", "removeMember"], ({ userId }) => ({ userId })],
  [["workspaceInvitations", "invite"], () => ({ email: "new@app.test", role: "member" })],
  [["workspaceInvitations", "inviteBatch"], () => ({ emails: ["new@app.test"], role: "member" })],
  [["workspaceInvitations", "cancel"], () => ({ invitationId: "any" })],
  [["workspaceEnvironment", "put"], () => ({ name: "TOKEN", value: SECRET_VALUE })],
  [
    ["workspaceEnvironment", "save"],
    () => ({ secret: true, variables: [{ name: "TOKEN", value: SECRET_VALUE }] }),
  ],
  [["workspaceEnvironment", "delete"], () => ({ name: "TOKEN" })],
  [["workspaceSandboxSetup", "putInstall"], () => ({ script: "echo changed" })],
  [
    ["workspaceSandboxSetup", "putRepository"],
    ({ repository }) => ({ repository, kind: "setup", script: "echo changed" }),
  ],
  [
    ["workspaceSandboxSetup", "putRunActions"],
    ({ repository }) => ({ repository, actions: [ACTION] }),
  ],
  [["workspaceSandboxSetup", "editRunAction"], ({ repository }) => ({ repository, ...ACTION })],
  [["workspaceSandboxSize", "put"], () => ({ vcpus: 4 })],
  [["workspaceGithub", "connect"], () => ({})],
  [["workspaceSentry", "install"], () => ({})],
  [["workspaceSentry", "disconnect"], () => ({ installationId: "any" })],
  [["workspaceLinear", "install"], () => ({})],
  [["workspaceLinear", "disconnect"], () => ({ organizationId: "any" })],
  [["workspaceSlackBot", "install"], () => ({})],
  [["workspaceSlackBot", "disconnect"], () => ({})],
  [["billing", "setup"], () => ({})],
  [["billing", "portal"], () => ({})],
];

const OWNED: readonly Gated[] = [
  [["workspaces", "setSlug"], () => ({ slug: "renamed" })],
  [["workspaces", "changeRole"], ({ userId }) => ({ userId, role: "admin" })],
  [["workspaces", "transfer"], ({ userId }) => ({ userId })],
  [["workspaces", "delete"], () => ({})],
];

vi.stubEnv("BETTER_AUTH_SECRET", "isolation-test-secret-with-enough-length");

const refusesTeammate = (role: WorkspaceRole, [path, input]: Gated) =>
  Effect.gen(function* () {
    const { two } = yield* IsolationTenants;
    yield* Database.use((db) =>
      db
        .update(member)
        .set({ role })
        .where(and(eq(member.organizationId, two.workspaceId), eq(member.userId, two.teammateId))),
    );
    const call = yield* openCaller;
    const before = yield* storedRows;

    const { status, text } = yield* call({ ...two, userId: two.teammateId }, path, {
      workspaceId: two.workspaceId,
      ...Object(input(two)),
    });

    expect({ status, answer: JSON.parse(text) }).toEqual({
      status: HOSTED_HTTP_STATUS.FORBIDDEN,
      answer: { error: HOSTED_API_ERROR.NOT_PERMITTED },
    });
    expect(yield* storedRows).toEqual(before);
  });

it.layer(isolationTenants, { excludeTestServices: true })("a workspace's gated writes", (it) => {
  for (const gated of [...MANAGED, ...OWNED]) {
    it.effect(`${gated[0].join(".")} refuses a plain member and changes nothing`, () =>
      refusesTeammate(WORKSPACE_ROLE.MEMBER, gated),
    );
  }

  for (const gated of OWNED) {
    it.effect(`${gated[0].join(".")} refuses an admin and changes nothing`, () =>
      refusesTeammate(WORKSPACE_ROLE.ADMIN, gated),
    );
  }

  it.effect("a saved secret is sealed at rest and absent from every answer", () =>
    Effect.gen(function* () {
      const { one } = yield* IsolationTenants;
      const { workspaceId } = one;
      const call = yield* openCaller;
      const variable = { name: "TOKEN", value: SECRET_VALUE };

      const answers = [
        yield* call(one, ["workspaceEnvironment", "save"], {
          workspaceId,
          secret: true,
          variables: [variable],
        }),
        yield* call(one, ["workspaceEnvironment", "put"], { workspaceId, ...variable }),
        yield* call(one, ["workspaceEnvironment", "list"], { workspaceId }),
      ];

      for (const { status, text } of answers) {
        expect(status).toBe(HOSTED_HTTP_STATUS.OK);
        expect(text).toContain("TOKEN");
        expect(text).not.toContain(SECRET_VALUE);
      }

      const stored = JSON.stringify(yield* storedRows);
      expect(stored).toContain("TOKEN");
      expect(stored).not.toContain(SECRET_VALUE);
    }),
  );
});
