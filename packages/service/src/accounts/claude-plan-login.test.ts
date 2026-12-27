import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { openProviderKey } from "@repo/database/models/provider-key-seal";
import { listProviderKeyRows } from "@repo/database/models/provider-key-store";
import { sandboxReleaseTombstoneTable } from "@repo/database/schemas";
import { getTestDB } from "@repo/database/testing";
import { PLAN_LOGIN_WORDS } from "@repo/features/agent-credentials-model";
import {
  PLAN_LOGIN,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
} from "@repo/features/provider-key-wire";
import { MEMORY_CALL, type MemoryCall, memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Effect, Redacted, Result } from "effect";
import { expect } from "vitest";
import {
  countedRejections,
  loginCommand,
  openPlanLogins,
  PLAN_LOGIN_RING,
  waitedOut,
} from "../testing/plan-login-rig.js";

const PATH = {
  START: "/api/account/claude/plan-login",
  POLL: "/api/account/claude/plan-login/poll",
  CODE: "/api/account/claude/plan-login/code",
  CANCEL: "/api/account/claude/plan-login/cancel",
} as const;

const SIGN_IN_URL =
  "https://claude.ai/oauth/authorize?code=true&client_id=test&scope=user%3Ainference&state=abc";

const CODE = `${"test-authorization-code-".repeat(2)}#${"test-state-".repeat(4)}`;

const TYPED = `\u001b[200~${CODE}\u001b[201~\r`;

const TOKEN = "sk-ant-oat01-fixture-setup-token-0000000000000000wxyz";

const PRINTED = {
  ADDRESS: `\u001b[2mOpen this link\u001b[22m\r\n\u001b]8;;${SIGN_IN_URL}\u0007${SIGN_IN_URL}\u001b]8;;\u0007\r\n\r\nPaste code here if prompted > `,
  TOKEN: `\r\nYour OAuth token (valid for 1 year):\r\n\r\n\u001b[33m${TOKEN}\u001b[39m\r\n\r\nStore this token securely.\r\n`,
  REFUSED: "\r\nOAuth error: That code wasn't accepted.\r\nPress Enter to retry",
  UNAVAILABLE:
    "\r\nOAuth error: The sign-in service couldn't finish signing you in (HTTP 503). Try again in a moment.\r\n",
  INCOMPLETE:
    "\u001b[2G\u001b[38;5;211m✘\u001b[4GThat\u001b[9Gdoesn't\u001b[17Glook\u001b[22Glike\u001b[27Gthe\u001b[31Gfull\u001b[36Gcode.\u001b[39m\r\n",
} as const;

const RESETS_AT = Date.UTC(2100, 0, 1);

const openClaude = (afterCode: string) =>
  Effect.gen(function* () {
    const claude = { deletes: true, prompted: true, failing: new Map<MemoryCall, number>() };

    const sandbox = memorySandbox({
      refuse: (call) => {
        const failures = claude.failing.get(call) ?? 0;

        if (failures > 0) {
          claude.failing.set(call, failures - 1);

          return { message: "the provider had a bad moment", status: 503 };
        }

        return call === MEMORY_CALL.DESTROY && !claude.deletes
          ? { message: "the box was not deleted" }
          : undefined;
      },
      run: (command) => {
        if (command.ask.args.at(-1) !== "cat '/home/agent/claude-login.out'") {
          return { exitCode: 1, stdout: "", stderr: "" };
        }

        const coded = loginCommand(sandbox.state.commands)?.input.includes(TYPED) === true;

        return {
          exitCode: 0,
          stdout: `${claude.prompted ? PRINTED.ADDRESS : ""}${coded ? afterCode : ""}`,
          stderr: "",
        };
      },
    });

    const logins = yield* openPlanLogins(sandbox, () =>
      Response.json(
        {},
        {
          headers: {
            "anthropic-ratelimit-unified-5h-utilization": "0.25",
            "anthropic-ratelimit-unified-5h-reset": String(RESETS_AT / 1000),
          },
        },
      ),
    );

    return { sandbox, claude, ...logins };
  });

const releasesDue = Effect.gen(function* () {
  const db = yield* Database;

  return yield* db
    .select({ instanceId: sandboxReleaseTombstoneTable.instanceId })
    .from(sandboxReleaseTombstoneTable);
});

it.layer(getTestDB())("a Claude plan's login through claude setup-token", (it) => {
  it.effect(
    "connects a plan from the token claude prints, sealed, its usage read, never answered or logged, and reachable by no other account",
    () =>
      Effect.gen(function* () {
        const { owner, other, workspace, sandbox, http, ask, logged } = yield* openClaude(
          PRINTED.TOKEN,
        );

        const started = yield* ask(owner, PATH.START);
        const loginId = String(started.body.loginId);
        expect((yield* ask(owner, PATH.POLL, { loginId })).body.loginUrl).toBe(SIGN_IN_URL);

        const theirs = yield* ask(other, PATH.POLL, { loginId });
        expect(theirs.body.outcome).toBe(PLAN_LOGIN.CANCELED);
        expect(theirs.text).not.toContain(SIGN_IN_URL);
        yield* ask(other, PATH.CODE, { loginId, code: "someone-else#abc" });
        yield* ask(other, PATH.CANCEL, { loginId });
        yield* ask(owner, "/api/account/gemini/plan-login/cancel", { loginId });
        expect(sandbox.state.deleted).toHaveLength(0);

        const login = loginCommand(sandbox.state.commands) ?? assert.fail("claude never started");
        expect(login.input).toEqual([]);
        expect(login.ask.env).not.toHaveProperty("CLAUDE_CODE_OAUTH_TOKEN");

        const coded = yield* ask(owner, PATH.CODE, { loginId, code: ` ${CODE}\n` });
        const connected = yield* ask(owner, PATH.POLL, { loginId });
        expect(coded.body.outcome).toBe(PLAN_LOGIN.CONNECTED);
        expect(connected.body.outcome).toBe(PLAN_LOGIN.CONNECTED);
        expect(login.input).toEqual([TYPED]);
        expect(sandbox.state.sandboxes.size).toBe(0);
        expect(coded.body.keys).toMatchObject({
          subscriptions: [{ usageWindows: [{ usedPercent: 25, resetsAt: RESETS_AT }] }],
        });
        expect(http.requests.map((request) => new URL(request.url).host)).toEqual([
          "api.anthropic.com",
        ]);

        const [row] = yield* listProviderKeyRows(
          owner,
          workspace,
          PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
        );

        const opened = openProviderKey(
          PLAN_LOGIN_RING,
          {
            userId: owner,
            provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
            kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
          },
          row ?? assert.fail("the plan was not kept"),
        );

        expect(Redacted.value(Result.getOrThrow(opened))).toBe(TOKEN);
        expect(
          yield* listProviderKeyRows(other, workspace, PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN),
        ).toEqual([]);

        for (const secret of [TOKEN, CODE]) {
          expect([coded.text, connected.text].join("\n")).not.toContain(secret);
          expect(logged.join("\n")).not.toContain(secret);
          expect(JSON.stringify(row)).not.toContain(secret);
          expect(
            sandbox.state.commands.flatMap((command) => command.ask.args).join("\n"),
          ).not.toContain(secret);
        }
      }),
  );

  it.effect("a sign-in lands where it was asked: beside the plans kept, or in the one named", () =>
    Effect.gen(function* () {
      const { owner, workspace, ask } = yield* openClaude(PRINTED.TOKEN);

      const connect = (landing: { readonly add?: boolean; readonly subscriptionId?: string }) =>
        Effect.gen(function* () {
          const loginId = String((yield* ask(owner, PATH.START, landing)).body.loginId);
          yield* ask(owner, PATH.CODE, { loginId, code: CODE });

          return yield* listProviderKeyRows(owner, workspace, PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN);
        });

      yield* connect({ add: true });
      const [first, second] = yield* connect({ add: true });
      assert.ok(first !== undefined && second !== undefined);

      const after = yield* connect({ subscriptionId: second.id });
      expect(after.map((row) => row.id)).toEqual([first.id, second.id]);
      expect(after[0]?.sealedKey).toBe(first.sealedKey);
      expect(after[1]?.sealedKey).not.toBe(second.sealedKey);
    }),
  );

  it.effect.each([
    {
      turnedDown: "a code Anthropic refuses",
      printed: PRINTED.REFUSED,
      why: "the code was not accepted",
    },
    {
      turnedDown: "a code claude finds incomplete",
      printed: PRINTED.INCOMPLETE,
      why: "the code was incomplete",
    },
    {
      turnedDown: "a token request that fails",
      printed: PRINTED.UNAVAILABLE,
      why: "the token request answered 503",
    },
  ])("$turnedDown fails the login at once though claude keeps running", ({ printed, why }) =>
    Effect.gen(function* () {
      const { owner, workspace, sandbox, ask, logged } = yield* openClaude(printed);
      const loginId = String((yield* ask(owner, PATH.START)).body.loginId);
      const coded = yield* ask(owner, PATH.CODE, { loginId, code: CODE });

      expect(coded.body.outcome).toBe(PLAN_LOGIN.REFUSED);
      expect(countedRejections(owner)).toEqual([
        { provider: "anthropic", kind: "claude_setup_token", rejection: "refused" },
      ]);
      expect(logged.join("\n")).toContain(`refused: ${why}`);
      expect(logged.join("\n")).not.toContain(CODE);
      expect(sandbox.state.sandboxes.size).toBe(0);
      expect(
        yield* listProviderKeyRows(owner, workspace, PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN),
      ).toEqual([]);
    }),
  );

  it.effect("a code sent before claude asks for one is not typed, and may be sent again", () =>
    Effect.gen(function* () {
      const { owner, sandbox, claude, ask } = yield* openClaude(PRINTED.TOKEN);
      claude.prompted = false;
      const loginId = String((yield* ask(owner, PATH.START)).body.loginId);
      const early = yield* ask(owner, PATH.CODE, { loginId, code: CODE });
      expect(early.body.outcome).toBe(PLAN_LOGIN.STARTING);
      expect(loginCommand(sandbox.state.commands)?.input).toEqual([]);

      claude.prompted = true;
      const coded = yield* ask(owner, PATH.CODE, { loginId, code: CODE });
      expect(coded.body.outcome).toBe(PLAN_LOGIN.CONNECTED);
    }),
  );

  it.effect.each([
    { step: "making the box", call: MEMORY_CALL.CREATE },
    { step: "running claude", call: MEMORY_CALL.START },
    { step: "typing the code", call: MEMORY_CALL.INPUT },
  ])("one failed call to the provider while $step does not fail the login", ({ call }) =>
    Effect.gen(function* () {
      const { owner, claude, ask } = yield* openClaude(PRINTED.TOKEN);
      claude.failing.set(call, 1);
      const loginId = String((yield* waitedOut(ask(owner, PATH.START))).body.loginId);
      const coded = yield* waitedOut(ask(owner, PATH.CODE, { loginId, code: CODE }));
      expect(claude.failing.get(call)).toBe(0);
      expect(coded.body.outcome).toBe(PLAN_LOGIN.CONNECTED);
    }),
  );

  it.effect("a box that never starts says so, rather than blaming a code nobody sent", () =>
    Effect.gen(function* () {
      const { owner, claude, ask } = yield* openClaude("");
      claude.failing.set(MEMORY_CALL.START, 10);
      const loginId = String((yield* waitedOut(ask(owner, PATH.START))).body.loginId);
      const polled = yield* ask(owner, PATH.POLL, { loginId });
      expect(polled.body).toEqual({
        outcome: PLAN_LOGIN.REFUSED,
        message: PLAN_LOGIN_WORDS.anthropic.START_FAILED,
      });
    }),
  );

  it.effect("a login polled as often as it asks to be, for a minute, is never turned away", () =>
    Effect.gen(function* () {
      const { owner, ask } = yield* openClaude("");
      const started = yield* ask(owner, PATH.START);
      const loginId = String(started.body.loginId);
      yield* ask(owner, PATH.CODE, { loginId, code: CODE });
      const polls = 60 / Number(started.body.intervalSeconds);

      for (let polled = 0; polled < polls; polled += 1) {
        const answer = yield* ask(owner, PATH.POLL, { loginId });
        expect(answer.body.outcome).toBe(PLAN_LOGIN.SIGNING_IN);
      }
    }),
  );

  it.effect(
    "a login's box is due for release before claude runs in it, until the box is deleted",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const { owner, sandbox, claude, ask } = yield* openClaude(PRINTED.TOKEN);
        const first = String((yield* ask(owner, PATH.START)).body.loginId);
        const [name] = [...sandbox.state.sandboxes.keys()];
        expect(yield* releasesDue).toContainEqual({ instanceId: name });

        yield* ask(owner, PATH.CANCEL, { loginId: first });
        expect(yield* releasesDue).not.toContainEqual({ instanceId: name });

        const second = String((yield* ask(owner, PATH.START)).body.loginId);
        const [kept] = [...sandbox.state.sandboxes.keys()];
        claude.deletes = false;
        yield* ask(owner, PATH.CANCEL, { loginId: second });
        expect(
          yield* db
            .select({ instanceId: sandboxReleaseTombstoneTable.instanceId })
            .from(sandboxReleaseTombstoneTable)
            .where(eq(sandboxReleaseTombstoneTable.instanceId, kept ?? "")),
        ).toEqual([{ instanceId: kept }]);
      }),
  );
});
