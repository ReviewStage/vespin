import { HOST_INSTALL_PATH } from "@repo/features/host-release";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Effect, Exit, Path } from "effect";
import * as FileSystem from "effect/FileSystem";

const APP_HOST_FOLDER = /\.app\/Contents\/Resources\/host\/?$/u;

export const HOST_VMS_COMMAND = {
  STOP: "stop-vms",
  DELETE: "delete-vms",
  CHECK: "check-vms",
} as const;

export type HostVmsCommand = (typeof HOST_VMS_COMMAND)[keyof typeof HOST_VMS_COMMAND];

const APP_COMMANDS: ReadonlySet<string | undefined> = new Set([
  "run",
  "version",
  "status",
  "cursor-login",
  HOST_VMS_COMMAND.STOP,
  HOST_VMS_COMMAND.DELETE,
  HOST_VMS_COMMAND.CHECK,
]);

export const COMMAND_LINK_OUTCOME = {
  LINKED: "linked",
  ALREADY: "already",
  LEFT: "left",
} as const;

export const APP_RUNS_HOST_WORDS = `This Mac's host is run by the ${PRODUCT_NAME} app. Manage it in ${PRODUCT_NAME} › Settings › Your machines.`;

export function appRefusesCommand(hostFolder: string, command: string | undefined): boolean {
  return APP_HOST_FOLDER.test(hostFolder) && !APP_COMMANDS.has(command);
}

function intoAccountReleases(path: Path.Path, home: string, link: string, target: string): boolean {
  const releases = path.join(home, ...HOST_INSTALL_PATH.RELEASES);
  const resolved = path.resolve(path.dirname(link), target);

  return resolved.startsWith(`${releases}${path.sep}`);
}

export const appHostCommandLinked = Effect.fnUntraced(function* (input: {
  readonly home: string;
  readonly launcher: string;
}) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const link = path.join(input.home, ...HOST_INSTALL_PATH.COMMAND_LINK);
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
