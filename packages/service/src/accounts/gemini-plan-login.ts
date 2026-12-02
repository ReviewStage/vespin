/**
 * gemini-plan-login.ts -- connecting an account's Google AI plan through `agy`'s own login, run by the service in a short-lived sandbox of the account's, one step at a time as the panel asks.
 *
 * Google's terms let a member's plan be used only by `agy` itself, so the
 * service never signs in, exchanges a code, calls Google, or refreshes a
 * token: `agy` does all of it. A start answers its login at once and, past
 * the answer, opens a sandbox of the account's own from the agents' image,
 * installs the pinned `agy` there (`@repo/agent-runner/agy-install`), and
 * starts `agy acp --login` with file storage forced, its stdin held open and
 * its output kept in a file there. Every delete of a login's sandbox runs
 * past the answer too, after the login's outcome is kept. A poll reads the address `agy` printed, Google's sign-in page,
 * which the panel shows; the account signs in and pastes the code Google
 * shows back, and the code goes to `agy`'s stdin and nowhere else. Once `agy`
 * has written its token file, a poll reads it and the auth state beside it
 * once, seals them whole as one of the account's `gemini_plan` rows (bound
 * to its kind, as every subscription is), added or in place of the plan its
 * start named, and deletes the sandbox, the files with
 * it. A Vercel function lives too briefly to wait on the account, so the
 * panel drives the polling, and every poll touches the sandbox so it runs
 * while the login does.
 *
 * The pending login (`@repo/database/models/gemini-plan-login-store`)
 * holds where it runs and whether its code went, never a secret, and a poll
 * runs under its row's lock, so two polls at once never seal one sign-in
 * twice. An account runs one login at a time: a start drops the others with
 * their sandboxes.
 *
 * A failure is answered as one of a fixed set. Nothing `agy` printed but
 * the sign-in address leaves the sandbox, and neither the code nor the
 * files are ever logged, traced, or answered.
 */

import { createHash, randomUUID } from "node:crypto";
import { agyInstallScript, agyPath } from "@repo/agent-runner/agy-install";
import { AGENT_USER, AGY_PIN } from "@repo/agent-runner/pins";
import {
  beginGeminiPlanLogin,
  dropGeminiPlanLogin,
  dropGeminiPlanLogins,
  type GeminiPlanLanding,
  type GeminiPlanLoginOwner,
  type GeminiPlanLoginRow,
  recordGeminiPlanLoginCodeSent,
  recordGeminiPlanLoginCommand,
  settleGeminiPlanLogin,
  withGeminiPlanLoginLocked,
} from "@repo/database/models/gemini-plan-login-store";
import { type KeyRing, sealProviderKey } from "@repo/database/models/provider-key-seal";
import { saveProviderKey } from "@repo/database/models/provider-key-store";
import {
  GEMINI_PLAN_LOGIN,
  type GeminiPlanLoginOutcome,
  type GeminiPlanLoginSettled,
  type GeminiPlanLoginStartAnswer,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
} from "@repo/features/provider-key-wire";
import { Sandbox } from "@repo/sandbox";
import { Data, DateTime, Duration, Effect, Option, Redacted, Schema } from "effect";
import { afterResponse } from "../http/after-response.js";

/** How long a login stands, its sandbox with it: long enough to sign in with Google and paste a code back. */
const LOGIN_LIFETIME = Duration.minutes(10);

/** How long `agy` may take to sign in once it has the code before the login reads as refused, as a wrong code leaves it waiting. */
const SIGN_IN_WAIT = Duration.minutes(1);

/** How often the panel asks after the login. */
const POLL_INTERVAL_SECONDS = 3;

/** How long a poll waits on `agy`'s exit before reading it as still running, so a poll holds its login's lock briefly. */
const EXIT_READ = Duration.millis(500);

/** What a login's sandbox is named: for the login alone, so no other sandbox stands under it. */
const SANDBOX_NAME = "gemini-login-";

/** The tag a login's sandbox carries, so the provider's list says what it is. */
const SANDBOX_TAG = { PURPOSE: "purpose", GEMINI_PLAN_LOGIN: "gemini-plan-login" } as const;

/** Where `agy` runs in the sandbox, as its runner will run it on an agent's: `agent`'s home holds its gemini folder. */
const AGY_HOME = `/home/${AGENT_USER}`;

/** The folder `agy` writes its sign-in into, under its home. */
const AGY_STATE = `${AGY_HOME}/.gemini/antigravity-cli`;

/** The files `agy`'s login leaves that its later runs read: the token file, and the auth state beside it. */
const AGY_FILES = {
  TOKEN: `${AGY_STATE}/antigravity-oauth-token`,
  AUTH_STATE: `${AGY_STATE}/cache/acp-auth-state.json`,
} as const;

/** Where `agy`'s login prints, which a poll reads Google's sign-in address from. */
const LOGIN_OUTPUT = `${AGY_HOME}/agy-login.out`;

/** The one address `agy`'s login prints that is shown: Google's own sign-in page. */
const SIGN_IN_ADDRESS = /https:\/\/accounts\.google\.com\/[^\s"'<>]+/u;

/** No file `agy` keeps of a sign-in is longer; one past it is none we keep. */
const MAX_FILE_BYTES = 65_536;

/** The environment `agy`'s login runs in: file storage forced, since a sandbox has no keyring, and no update of its own. */
const LOGIN_ENV = {
  HOME: AGY_HOME,
  USER: AGENT_USER,
  LOGNAME: AGENT_USER,
  AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "true",
  AGY_CLI_DISABLE_AUTO_UPDATE: "1",
} as const;

/** What the account's `gemini_plan` row seals, as JSON: `agy`'s files as it wrote them, for `agy` alone to read again. */
const SealedPlanJson = Schema.fromJsonString(
  Schema.Struct({
    version: Schema.Literal(1),
    agyVersion: Schema.String,
    token: Schema.String,
    authState: Schema.optionalKey(Schema.String),
  }),
);

/** The hint a Google AI plan is shown by: it has no key to show the end of. */
const GEMINI_PLAN_HINT = "Google AI";

/** Why a step of the sandbox did not go, for the caller's fixed answer; never `agy`'s words. */
class LoginSandboxFailed extends Data.TaggedError("LoginSandboxFailed") {}

/** What a poll answers: how the login stands, the address while it waits for the code, and whether this poll connected it. */
export interface GeminiPlanPoll {
  readonly outcome: GeminiPlanLoginOutcome;
  readonly loginUrl?: string;
  readonly connectedNow: boolean;
}

/** The sandbox a login runs in, named by a digest of its id. */
function sandboxNameOf(loginId: string): string {
  return `${SANDBOX_NAME}${createHash("sha256").update(loginId).digest("hex").slice(0, 32)}`;
}

/** A value quoted for `sh`, whatever it holds. */
function quoted(value: string): string {
  return `'${value.replaceAll("'", `'"'"'`)}'`;
}

/** The script that prints each of `agy`'s sign-in files as one line of base64, an empty line where it wrote none or one past `MAX_FILE_BYTES`, which is never read out. */
function readFilesScript(): string {
  return [AGY_FILES.TOKEN, AGY_FILES.AUTH_STATE]
    .map(
      (file) =>
        `if [ -s ${quoted(file)} ] && [ "$(stat -c %s ${quoted(file)})" -le ${MAX_FILE_BYTES} ]; then base64 -w0 ${quoted(file)}; fi; echo`,
    )
    .join("\n");
}

/** A file as one line of the read printed it, or none where it was empty or too long to be one `agy` keeps. */
function fileOf(line: string | undefined): string | undefined {
  if (line === undefined || line === "") return undefined;
  const bytes = Buffer.from(line, "base64");

  return bytes.length === 0 || bytes.length > MAX_FILE_BYTES ? undefined : bytes.toString("utf8");
}

/** Runs a script as root in the login's sandbox, answering what it printed, or failing where it did not end well. */
const asRoot = (sandboxName: string, script: string) =>
  Effect.flatMap(Sandbox, (api) =>
    api.run(sandboxName, { command: "sudo", args: ["-n", "sh", "-c", script] }),
  ).pipe(
    Effect.flatMap((ran) =>
      ran.exitCode === 0 ? Effect.succeed(ran.stdout) : Effect.fail(new LoginSandboxFailed()),
    ),
  );

/** The login's sandbox deleted, whatever came of it: a delete that failed leaves a sandbox that stops on its own, its disk discarded. */
const sandboxDeleted = (sandboxName: string) =>
  Effect.ignore(Effect.flatMap(Sandbox, (api) => api.delete(sandboxName)));

/**
 * The login's sandbox deleted once the answer has left (`afterResponse`).
 * Note that a delete waits on the provider's stop, which may take longer
 * than a poll's deadline, so no answer waits on one, and none runs inside a
 * login's transaction, whose outcome is kept first.
 */
const sandboxDeletedLater = (sandboxName: string) =>
  afterResponse("A Google AI plan login's sandbox delete", sandboxDeleted(sandboxName));

/** `agy`'s login started in the sandbox named: it opened from the image, `agy` installed, and `agy acp --login` running as `agent` with its stdin held open; answers the command's id. */
const loginStarted = (sandboxName: string, image: string) =>
  Effect.gen(function* () {
    const api = yield* Sandbox;
    yield* api.create({
      name: sandboxName,
      from: { image },
      tags: { [SANDBOX_TAG.PURPOSE]: SANDBOX_TAG.GEMINI_PLAN_LOGIN },
      env: {},
      user: { name: AGENT_USER, homeFolders: [] },
    });
    yield* asRoot(sandboxName, agyInstallScript());

    // Note that `exec` hands `agy` the shell's stdin, which the code is written to.
    return yield* api.start(sandboxName, {
      user: AGENT_USER,
      command: "sh",
      args: ["-c", `exec ${quoted(agyPath())} acp --login > ${quoted(LOGIN_OUTPUT)} 2>&1`],
      cwd: AGY_HOME,
      env: LOGIN_ENV,
    });
  });

/**
 * `agy`'s login started in the login's own sandbox and recorded on it: the
 * sandbox deleted and the login settled refused where the sandbox could not
 * run it, and the sandbox deleted where the login was dropped meanwhile, by
 * a later start or a cancel, or its command could not be recorded, since
 * nothing would ask after it again.
 */
const loginProvisioned = (owner: GeminiPlanLoginOwner, sandboxName: string, image: string) =>
  Effect.gen(function* () {
    const commandId = yield* Effect.option(loginStarted(sandboxName, image));

    if (Option.isNone(commandId)) {
      yield* settleGeminiPlanLogin(owner, GEMINI_PLAN_LOGIN.REFUSED);
      yield* sandboxDeleted(sandboxName);

      return;
    }

    const recorded = yield* recordGeminiPlanLoginCommand(owner, commandId.value).pipe(
      Effect.tapError(() => sandboxDeleted(sandboxName)),
    );

    if (!recorded) yield* sandboxDeleted(sandboxName);
  });

/**
 * Begins a Google AI plan's login for the account: a pending login of its
 * own, dropping any other it held with its sandbox, answered at once, and
 * `agy`'s login started in a sandbox of its own opened from `image` once the
 * answer has left (`loginProvisioned`). Note that the sandbox is opened past
 * the answer, because opening it and installing `agy` may take longer than a
 * request's deadline; the login reads as starting until it is recorded.
 */
export const startGeminiPlanLogin = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  image: string,
  landing: GeminiPlanLanding = {},
) {
  const owner: GeminiPlanLoginOwner = { userId, loginId: randomUUID() };
  const sandboxName = sandboxNameOf(owner.loginId);
  const now = yield* DateTime.nowAsDate;
  const expiresAt = new Date(now.getTime() + Duration.toMillis(LOGIN_LIFETIME));
  const dropped = yield* beginGeminiPlanLogin(owner, sandboxName, landing, expiresAt, now);
  yield* Effect.forEach(dropped, sandboxDeletedLater, { discard: true });
  yield* afterResponse(
    "A Google AI plan login's sandbox",
    loginProvisioned(owner, sandboxName, image),
  );

  const start: GeminiPlanLoginStartAnswer = {
    loginId: owner.loginId,
    intervalSeconds: POLL_INTERVAL_SECONDS,
    expiresAt: expiresAt.getTime(),
  };

  return start;
});

/**
 * The account's sign-in sealed and kept from `agy`'s files as a Google AI
 * plan of its own, where its login's row says it lands: added at the bottom
 * of the account's order, in place of the plan it names, or, naming
 * neither, in place of its first; false where `agy` wrote no token.
 */
const signInKept = (
  owner: GeminiPlanLoginOwner,
  landing: GeminiPlanLoginRow,
  ring: KeyRing,
  printed: string,
  now: Date,
) =>
  Effect.gen(function* () {
    const [tokenLine, authStateLine] = printed.split("\n");
    const token = fileOf(tokenLine);

    if (token === undefined) return false;
    const authState = fileOf(authStateLine);

    const json = Schema.encodeSync(SealedPlanJson)({
      version: 1,
      agyVersion: AGY_PIN.VERSION,
      token,
      ...(authState === undefined ? undefined : { authState }),
    });

    const sealed = sealProviderKey(
      ring,
      {
        userId: owner.userId,
        provider: PROVIDER_KEY_PROVIDER.GOOGLE,
        kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
      },
      Redacted.make(json),
    );

    yield* saveProviderKey(
      owner.userId,
      PROVIDER_KEY_PROVIDER.GOOGLE,
      PROVIDER_KEY_KIND.GEMINI_PLAN,
      sealed,
      GEMINI_PLAN_HINT,
      null,
      now,
      null,
      {
        add: landing.adds,
        ...(landing.replaces === null ? undefined : { subscriptionId: landing.replaces }),
      },
    );

    return true;
  });

/**
 * One check of the account's login, under its row's lock: how it settled,
 * where it did; expired once it lapsed; starting until `agy` printed
 * Google's address, then waiting for the code with it; signing in once the
 * code went, until `agy` wrote its token, which connects it as the module's
 * header says; and refused where `agy` ended, or took too long with the
 * code, without one. A login that is not the account's, or no longer
 * stands, reads as canceled.
 */
export const pollGeminiPlanLogin = /* @__PURE__ */ Effect.fnUntraced(function* (
  owner: GeminiPlanLoginOwner,
  ring: KeyRing,
) {
  return yield* withGeminiPlanLoginLocked(
    owner,
    Effect.fnUntraced(function* (locked) {
      const answer = (outcome: GeminiPlanLoginOutcome, more?: Partial<GeminiPlanPoll>) =>
        ({ outcome, connectedNow: false, ...more }) satisfies GeminiPlanPoll;

      if (Option.isNone(locked)) return answer(GEMINI_PLAN_LOGIN.CANCELED);
      const row = locked.value;

      if (row.outcome !== null) return answer(row.outcome);
      const api = yield* Sandbox;

      const settle = (outcome: GeminiPlanLoginSettled) =>
        Effect.andThen(
          Effect.andThen(
            settleGeminiPlanLogin(owner, outcome),
            sandboxDeletedLater(row.sandboxName),
          ),
          Effect.succeed(
            answer(outcome, { connectedNow: outcome === GEMINI_PLAN_LOGIN.CONNECTED }),
          ),
        );

      const now = yield* DateTime.nowAsDate;

      if (now.getTime() >= row.expiresAt.getTime()) return yield* settle(GEMINI_PLAN_LOGIN.EXPIRED);

      if (row.commandId === null) return answer(GEMINI_PLAN_LOGIN.STARTING);
      yield* Effect.ignore(api.touch(row.sandboxName));
      const exit = yield* Effect.option(api.commandExit(row.sandboxName, row.commandId, EXIT_READ));
      const ended = Option.isSome(exit) && exit.value !== null;

      if (row.codeSentAt === null) {
        const printed = yield* Effect.option(
          asRoot(row.sandboxName, `cat ${quoted(LOGIN_OUTPUT)}`),
        );

        const address = Option.flatMap(printed, (text) =>
          Option.fromNullishOr(SIGN_IN_ADDRESS.exec(text)?.[0]),
        );

        // Note that a command the provider no longer knows has ended as surely as one that exited.
        if (ended) return yield* settle(GEMINI_PLAN_LOGIN.REFUSED);

        return Option.isNone(address)
          ? answer(GEMINI_PLAN_LOGIN.STARTING)
          : answer(GEMINI_PLAN_LOGIN.AWAITING_CODE, { loginUrl: address.value });
      }

      const printed = yield* Effect.option(asRoot(row.sandboxName, readFilesScript()));

      if (Option.isSome(printed) && (yield* signInKept(owner, row, ring, printed.value, now))) {
        return yield* settle(GEMINI_PLAN_LOGIN.CONNECTED);
      }

      const waited = now.getTime() - row.codeSentAt.getTime() >= Duration.toMillis(SIGN_IN_WAIT);

      if (ended || waited) return yield* settle(GEMINI_PLAN_LOGIN.REFUSED);

      return answer(GEMINI_PLAN_LOGIN.SIGNING_IN);
    }),
  );
});

/**
 * The code Google showed, or the address of the page it landed on, handed
 * to the login's `agy` on its stdin, once, while the login waits for it.
 * Note that every whitespace character is taken out first, since neither a
 * code nor an address holds one and a line break would end `agy`'s read
 * early. A login past waiting for its code answers how it stands, and its
 * `agy` hears nothing.
 */
export const sendGeminiPlanLoginCode = /* @__PURE__ */ Effect.fnUntraced(function* (
  owner: GeminiPlanLoginOwner,
  code: Redacted.Redacted<string>,
) {
  return yield* withGeminiPlanLoginLocked(
    owner,
    Effect.fnUntraced(function* (locked) {
      if (Option.isNone(locked)) return GEMINI_PLAN_LOGIN.CANCELED;
      const row = locked.value;

      if (row.outcome !== null) return row.outcome;

      if (row.commandId === null) return GEMINI_PLAN_LOGIN.STARTING;

      if (row.codeSentAt !== null) return GEMINI_PLAN_LOGIN.SIGNING_IN;
      const now = yield* DateTime.nowAsDate;

      // Note that a lapsed login takes no code: it settles expired, its sandbox with it, as its next poll would.
      if (now.getTime() >= row.expiresAt.getTime()) {
        yield* settleGeminiPlanLogin(owner, GEMINI_PLAN_LOGIN.EXPIRED);
        yield* sandboxDeletedLater(row.sandboxName);

        return GEMINI_PLAN_LOGIN.EXPIRED;
      }

      const typed = Redacted.value(code).replace(/\s/gu, "");

      if (typed === "") return GEMINI_PLAN_LOGIN.AWAITING_CODE;
      const api = yield* Sandbox;

      const sent = yield* Effect.option(
        api.writeStdin(row.sandboxName, row.commandId, `${typed}\n`),
      );

      if (Option.isNone(sent)) {
        yield* settleGeminiPlanLogin(owner, GEMINI_PLAN_LOGIN.REFUSED);
        yield* sandboxDeletedLater(row.sandboxName);

        return GEMINI_PLAN_LOGIN.REFUSED;
      }

      yield* recordGeminiPlanLoginCodeSent(owner, now);

      return GEMINI_PLAN_LOGIN.SIGNING_IN;
    }),
  );
});

/** The account's login dropped, with its sandbox; a plan it already connected stands. */
export const cancelGeminiPlanLogin = /* @__PURE__ */ Effect.fnUntraced(function* (
  owner: GeminiPlanLoginOwner,
) {
  const dropped = yield* dropGeminiPlanLogin(owner);

  if (Option.isSome(dropped)) yield* sandboxDeletedLater(dropped.value);
});

/**
 * The account's logins that would connect in place of the plan of this id
 * dropped with their sandboxes, as disconnecting that plan does first;
 * every login it holds where no plan is named. A login adding a plan or
 * reconnecting another stands. Note that a login connecting at that moment
 * holds its row's lock, so the drop waits for it and the plan it kept is
 * then removed with the rest.
 */
export const geminiPlanLoginsDropped = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  subscriptionId?: string,
) {
  const dropped = yield* dropGeminiPlanLogins(userId, subscriptionId);
  yield* Effect.forEach(dropped, sandboxDeletedLater, { discard: true });
});
