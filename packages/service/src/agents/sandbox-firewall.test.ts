import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  readFirewallClones,
  readFirewallLaunch,
} from "@repo/database/models/sandbox-firewall-store";
import { createTask } from "@repo/database/models/task-store";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, openTaskAgent, openWorkspace } from "@repo/database/testing";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import type { HeaderRule, NetworkPolicy } from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { Effect, Redacted } from "effect";
import { LOCAL_AGENT_ENVIRONMENT } from "../testing/local-agent.js";
import {
  composePolicy,
  LAUNCH_SWAP,
  placeholderSwap,
  sandboxFirewall,
} from "./sandbox-firewall.js";

const REPOSITORY = "Acme/Relay";
const WRITE_TOKEN = "ghs_write_fixture";
const READ_TOKEN = "ghs_read_fixture";
const OWN_TOKEN = "ghp_own_fixture";
const BEARER = "Bearer runner-bearer-fixture";
const APP = { kind: GITHUB_ACCESS.APP } as const;
const SERVICE_HOST = "app.service.test";

const basic = (token: string, login = "x-access-token") =>
  `Basic ${Buffer.from(`${login}:${token}`).toString("base64")}`;

const BEARER_RULE = {
  headers: { authorization: "Bearer runner-placeholder-fixture" },
  set: { authorization: BEARER },
};

const WRITE_RULE = { set: { authorization: basic(WRITE_TOKEN) } };

const CLONE_RULES = ["info/refs", "git-upload-pack", "git-receive-pack"].map((endpoint) => ({
  path: { exact: `/${REPOSITORY}.git/${endpoint}` },
  set: { authorization: basic(READ_TOKEN) },
}));

const write = { token: Redacted.make(WRITE_TOKEN), fullName: REPOSITORY, access: APP };
const read = { token: Redacted.make(READ_TOKEN), fullName: REPOSITORY, access: APP };

const own = {
  token: Redacted.make(OWN_TOKEN),
  fullName: REPOSITORY,
  access: {
    kind: GITHUB_ACCESS.TOKEN,
    githubLogin: "octo",
    githubUserId: "1",
    markInvalid: Effect.void,
  },
} as const;

const OWN_RULE = { set: { authorization: basic(OWN_TOKEN, "octo") } };

const swapOf = (domain: string, placeholder: string, value: string) =>
  placeholderSwap({
    domain,
    header: "authorization",
    placeholder: Redacted.make(placeholder),
    value: Redacted.make(value),
  });

const bearerLaunch = (agentId: string) => ({
  agentId,
  swaps: new Map([
    [LAUNCH_SWAP.RUNNER, swapOf(SERVICE_HOST, "Bearer runner-placeholder-fixture", BEARER)],
  ]),
});

const ownSession = Effect.gen(function* () {
  const userId = `user-${randomUUID()}`;
  yield* Effect.flatMap(Database, (db) =>
    db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
  );
  const organizationId = yield* openWorkspace(userId);
  const task = yield* createTask(userId, { organizationId });
  const agentId = yield* openTaskAgent(userId, organizationId, task.id);

  return {
    userId,
    agentId,
    name: `sandbox-${randomUUID()}`,
    sandboxSessionId: `sbs_${randomUUID()}`,
  };
});

function standing(session: Effect.Success<typeof ownSession>) {
  const sandbox = memorySandbox();
  sandbox.stand({ name: session.name, running: session.sandboxSessionId });

  return {
    firewall: sandboxFirewall(sandbox.service),
    policies: () => sandbox.state.policies.map((each) => each.policy),
  };
}

it.layer(getTestDB())("a sandbox session's firewall", (it) => {
  it.effect(
    "each write carries what its writer names beside the launch's swaps, and the kept launch holds no value in the clear",
    () =>
      Effect.gen(function* () {
        const session = yield* ownSession;
        const { firewall, policies } = standing(session);

        const kept = yield* Effect.gen(function* () {
          yield* firewall.keepLaunch(session, bearerLaunch(session.agentId));
          yield* firewall.write(session, { github: write });
          yield* firewall.write(session, { github: write, clone: read });

          return yield* readFirewallLaunch(session);
        }).pipe(Effect.provide(LOCAL_AGENT_ENVIRONMENT));

        assert.deepEqual(policies(), [
          {
            hosts: {
              "github.com": [WRITE_RULE],
              "api.github.com": [WRITE_RULE],
              [SERVICE_HOST]: [BEARER_RULE],
            },
          },
          {
            hosts: {
              "github.com": [WRITE_RULE, ...CLONE_RULES],
              "api.github.com": [WRITE_RULE],
              [SERVICE_HOST]: [BEARER_RULE],
            },
          },
        ]);
        assert.ok(kept !== undefined);
        assert.equal(kept.agentId, session.agentId);

        for (const value of [BEARER, "runner-placeholder-fixture"]) {
          assert.equal(kept.sealedEntries.includes(value), false);
        }
      }),
  );

  it.effect(
    "the clones an agent's copy keeps stand in every write until it keeps none, held sealed",
    () =>
      Effect.gen(function* () {
        const session = yield* ownSession;
        const { firewall, policies } = standing(session);

        const sealed = yield* Effect.gen(function* () {
          yield* firewall.keepClones(session, session.agentId, [read]);
          yield* firewall.write(session, { github: write });
          const kept = yield* readFirewallClones(session);
          yield* firewall.keepClones(session, session.agentId, []);
          yield* firewall.write(session, { github: own });

          return kept;
        }).pipe(Effect.provide(LOCAL_AGENT_ENVIRONMENT));

        assert.deepEqual(policies(), [
          { hosts: { "github.com": [WRITE_RULE, ...CLONE_RULES], "api.github.com": [WRITE_RULE] } },
          { hosts: { "github.com": [OWN_RULE], "api.github.com": [OWN_RULE] } },
        ]);
        assert.ok(sealed !== undefined);
        assert.equal(sealed.includes(READ_TOKEN), false);
      }),
  );
});

const pathMatches = (rule: HeaderRule, path: string) =>
  rule.path === undefined ||
  ("exact" in rule.path ? path === rule.path.exact : path.startsWith(rule.path.startsWith));

const authorizationOn = (policy: NetworkPolicy, path: string) =>
  policy.hosts["github.com"]?.find((rule) => pathMatches(rule, path))?.set.authorization;

it("a batch's clones each carry their own read token, on their own repository's git endpoints alone", () => {
  const other = { token: Redacted.make("ghs_other_fixture"), fullName: "Acme/Ledger", access: APP };
  const policy = composePolicy({ clones: [read, other] }, new Map());

  assert.deepEqual(
    [
      "/Acme/Relay.git/info/refs",
      "/Acme/Relay.git/git-upload-pack",
      "/Acme/Relay.git/git-receive-pack",
      "/Acme/Ledger.git/git-upload-pack",
      "/Acme/Relay.git/../../Acme/Vault.git/info/refs",
      "/Acme/Relay.git/info/../../Ledger.git/git-upload-pack",
    ].map((path) => authorizationOn(policy, path)),
    [
      basic(READ_TOKEN),
      basic(READ_TOKEN),
      basic(READ_TOKEN),
      basic("ghs_other_fixture"),
      undefined,
      undefined,
    ],
  );
});
