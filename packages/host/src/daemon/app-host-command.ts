import { PRODUCT_NAME } from "@repo/features/product-name";
import { Effect, Exit, Path } from "effect";
import * as FileSystem from "effect/FileSystem";

const COMMAND_LINK = [".local", "bin", "vespin-host"] as const;
const ACCOUNT_RELEASES = [".local", "share", "vespin-host"] as const;

const APP_HOST_FOLDER = /\.app\/Contents\/Resources\/host\/?$/u;

const APP_COMMANDS: ReadonlySet<string | undefined> = new Set([
  "run",
  "version",
  "status",
  "cursor-login",
]);

export const COMMAND_LINK_OUTCOME = {
  LINKED: "linked",
  ALREADY: "already",
  LEFT: "left",
} as const;

export type CommandLinkOutcome = (typeof COMMAND_LINK_OUTCOME)[keyof typeof COMMAND_LINK_OUTCOME];

export const APP_RUNS_HOST_WORDS = `This Mac's host is run by the ${PRODUCT_NAME} app. Manage it in ${PRODUCT_NAME} › Settings › Machines.`;

export function appRefusesCommand(hostFolder: string, command: string | undefined): boolean {
  return APP_HOST_FOLDER.test(hostFolder) && !APP_COMMANDS.has(command);
}

function intoAccountReleases(path: Path.Path, home: string, link: string, target: string): boolean {
  const releases = path.join(home, ...ACCOUNT_RELEASES);
  const resolved = path.resolve(path.dirname(link), target);

  return resolved.startsWith(`${releases}${path.sep}`);
}

export const appHostCommandLinked = Effect.fnUntraced(function* (input: {
  readonly home: string;
  readonly launcher: string;
}) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const link = path.join(input.home, ...COMMAND_LINK);
  const target = yield* Effect.exit(fileSystem.readLink(link));

  if (Exit.isSuccess(target)) {
    if (target.value === input.launcher) return COMMAND_LINK_OUTCOME.ALREADY;

    if (!intoAccountReleases(path, input.home, link, target.value)) {
      return COMMAND_LINK_OUTCOME.LEFT;
    }
  } else if (yield* fileSystem.exists(link)) {
    return COMMAND_LINK_OUTCOME.LEFT;
  }

  yield* fileSystem.makeDirectory(path.dirname(link), { recursive: true });
  const beside = `${link}.app-link`;
  yield* fileSystem.remove(beside, { force: true });
  yield* fileSystem.symlink(input.launcher, beside);
  yield* fileSystem.rename(beside, link);

  return COMMAND_LINK_OUTCOME.LINKED;
});
