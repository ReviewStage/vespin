import { pathToFileURL } from "node:url";
import type { AgentToolPin } from "@repo/agent-runner/pins";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Effect, Option, Result } from "effect";
import { localAgentTool } from "../local-agent-tools.js";

const CURSOR_LOGIN_EXIT = {
  SIGNED_IN: 0,
  FAILED: 1,
  NO_CURSOR: 2,
} as const;

type CursorModule = typeof import("@cursor/sdk");

const LOGGED_IN = "logged-in";

const cursorModuleAt = (entry: string) =>
  Effect.tryPromise((): Promise<CursorModule> => import(pathToFileURL(entry).href)).pipe(
    Effect.option,
  );

const asWhom = (email: string | undefined): string => (email === undefined ? "" : ` as ${email}`);

export const cursorLogin = Effect.fnUntraced(function* (input: {
  readonly stateRoot: string;
  readonly pin: AgentToolPin | undefined;
  readonly deviceName: string;
  readonly again: boolean;
  readonly say: (line: string) => void;
}) {
  const { pin } = input;
  const say = (line: string) => Effect.sync(() => input.say(line));

  if (pin === undefined) {
    yield* say(
      `Grok Build agents run on a Mac or in the cloud, so this machine keeps no Grok Build.`,
    );

    return CURSOR_LOGIN_EXIT.NO_CURSOR;
  }

  const entry = yield* localAgentTool(input.stateRoot, pin, say("Fetching Grok Build's SDK…"));

  if (Option.isNone(entry)) {
    yield* say(
      "Grok Build's SDK couldn't be downloaded or didn't pass its check. Try again later.",
    );

    return CURSOR_LOGIN_EXIT.FAILED;
  }

  const sdk = yield* cursorModuleAt(entry.value);

  if (Option.isNone(sdk)) {
    yield* say("Grok Build's SDK couldn't be loaded. Try again later.");

    return CURSOR_LOGIN_EXIT.FAILED;
  }

  const { auth } = sdk.value.Cursor;
  const standing = yield* Effect.tryPromise(() => auth.status()).pipe(Effect.option);

  if (Option.isSome(standing) && standing.value.status === LOGGED_IN && !input.again) {
    yield* say(
      `This Mac is already signed in to Grok Build${asWhom(standing.value.email)}. Run it with --again to sign in as someone else.`,
    );

    return CURSOR_LOGIN_EXIT.SIGNED_IN;
  }

  const signedIn = yield* Effect.tryPromise(() =>
    auth.login({
      apiKeyName: `${PRODUCT_NAME} on ${input.deviceName}`,
      onLoginUrl: (url) =>
        input.say(`Approve the sign-in in your browser. If it didn't open, go to ${url}`),
    }),
  ).pipe(Effect.result);

  if (Result.isFailure(signedIn)) {
    yield* say("Grok Build's sign-in didn't finish. Run this again to try once more.");

    return CURSOR_LOGIN_EXIT.FAILED;
  }

  yield* say(
    `Signed in to Grok Build${asWhom(signedIn.success.email)}. Grok Build agents can now run on this Mac.`,
  );

  return CURSOR_LOGIN_EXIT.SIGNED_IN;
});
