import { HOSTED_API_ERROR } from "@repo/features";
import { CLI_EXIT } from "@repo/features/cli-exit";
import { HOSTED_DEADLINE } from "@repo/features/hosted-link";
import { sniffImageType } from "@repo/features/image-signature";
import { WORKSPACE_PHOTO_BOUNDS, WORKSPACE_PHOTO_TYPE } from "@repo/features/workspace-wire";
import { Effect, FileSystem, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { Base64 } from "effect/encoding";
import { answer, CommandFailed } from "../output.js";
import { askService, session } from "../session.js";
import { resolveWorkspace } from "../workspace.js";

const PHOTO_WORDS = `A workspace photo is a ${Object.values(WORKSPACE_PHOTO_TYPE).join(", ")} image of at most ${WORKSPACE_PHOTO_BOUNDS.MAX_BYTES} bytes.`;

const PHOTO_REFUSAL_WORDS = {
  [HOSTED_API_ERROR.NOT_PERMITTED]: "Only the workspace's owner or an admin may set its photo.",
  [HOSTED_API_ERROR.INVALID_REQUEST]: PHOTO_WORDS,
} as const;

const photoUrlOf = Effect.fnUntraced(function* (file: string) {
  const fileSystem = yield* FileSystem.FileSystem;

  const bytes = yield* Effect.mapError(
    fileSystem.readFile(file),
    () => new CommandFailed({ exit: CLI_EXIT.USAGE, message: `Could not read ${file}.` }),
  );

  const type = sniffImageType(bytes);

  if (type === undefined) {
    return yield* new CommandFailed({ exit: CLI_EXIT.USAGE, message: PHOTO_WORDS });
  }

  return `data:${type};base64,${Base64.encode(bytes)}`;
});

export const workspacePhotoCommand = Command.make(
  "photo",
  {
    file: Argument.String("file").pipe(
      Argument.withDescription("The photo: a PNG, JPEG, or WebP file, such as a 256-pixel square"),
      Argument.optional,
    ),
    remove: Flag.Boolean("remove").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "Remove the photo; your own first workspace then shows your sign-in picture to every member",
      ),
    ),
  },
  ({ file, remove }) =>
    Effect.gen(function* () {
      const named = Option.getOrUndefined(file);

      if ((named === undefined) === !remove) {
        return yield* new CommandFailed({
          exit: CLI_EXIT.USAGE,
          message: "Name a photo file, or pass --remove, not both.",
        });
      }

      const { workspace } = yield* resolveWorkspace;
      const photo = named === undefined ? null : yield* photoUrlOf(named);
      const { hosted } = yield* session;

      const { workspace: changed } = yield* askService(
        hosted.workspaces.setPhoto,
        { workspaceId: workspace.id, photo },
        HOSTED_DEADLINE.USUAL,
        PHOTO_REFUSAL_WORDS,
      );

      yield* answer({
        json: {
          workspace: {
            id: changed.id,
            slug: changed.slug,
            name: changed.name,
            photoVersion: changed.photoVersion ?? null,
          },
        },
        lines: [
          photo === null ? `Removed ${changed.name}'s photo.` : `Set ${changed.name}'s photo.`,
        ],
        ids: [changed.id],
      });
    }),
).pipe(
  Command.withDescription("Set or remove the workspace's photo (owner or admin)"),
  Command.withExamples([
    { command: "vespin workspace photo logo.png", description: "Set the photo" },
    { command: "vespin workspace photo --remove", description: "Remove the photo" },
  ]),
);
