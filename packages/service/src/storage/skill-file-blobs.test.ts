import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  installSkill,
  removeInstalledSkill,
  type StoredSkillFile,
  sessionInstalledSkills,
} from "@repo/database/models/installed-skill-store";
import { attachmentBlobTombstone } from "@repo/database/schemas/attachment-blob-tombstone";
import { asMember, getTestDB, openAccount } from "@repo/database/testing";
import { INSTALLED_SKILL_SCOPE, INSTALLED_SKILL_SOURCE } from "@repo/features/installed-skill-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { Duration, Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { dueCheckListener } from "../due-checks/due-checks.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import { withAttachmentUploads } from "./attachment-uploads.js";
import { putSkillFiles, skillFileBytes } from "./skill-file-blobs.js";

const blobs = memoryBlobStore();

const services = Layer.provideMerge(
  dueCheckListener,
  Layer.mergeAll(getTestDB(), blobs.layer, noNetwork, memorySandbox().layer),
);

const TEXT = "---\nname: notes\n---\n# Notes\n";
const FILE = { path: "SKILL.md", bytes: new TextEncoder().encode(TEXT) };

const installed = (userId: string, files: readonly StoredSkillFile[]) =>
  asMember(userId, (db) =>
    installSkill(db, {
      owner: { scope: INSTALLED_SKILL_SCOPE.PERSONAL },
      name: "notes",
      description: "Writes notes.",
      userInvocable: true,
      source: { type: INSTALLED_SKILL_SOURCE.TEXT },
      files,
    }),
  );

const onlyFile = (userId: string) =>
  Effect.gen(function* () {
    const [skill] = yield* asMember(userId, (db) => sessionInstalledSkills(db, null));
    const file = skill?.files[0];
    assert.ok(file);

    const bytes = yield* skillFileBytes(file.blobKey);

    return { blobKey: file.blobKey, text: new TextDecoder().decode(bytes) };
  });

it.layer(services)("a skill file's stored object", (it) => {
  it.effect("is read back, and purged once the skill is removed", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;

      const skill = Option.getOrThrow(
        yield* withAttachmentUploads(
          Effect.flatMap(putSkillFiles([FILE]), (files) => installed(userId, files)),
        ),
      );

      const { blobKey, text } = yield* onlyFile(userId);
      assert.equal(text, TEXT);

      yield* asMember(userId, (db) => removeInstalledSkill(db, skill.id));
      yield* TestClock.adjust(Duration.seconds(10));
      assert.equal(blobs.objects.has(blobKey), false);
    }),
  );

  it.effect("is tombstoned when its install is refused, and not when it is made", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;

      const install = withAttachmentUploads(
        Effect.flatMap(putSkillFiles([FILE]), (files) => installed(userId, files)),
      );

      yield* install;
      const { blobKey: kept } = yield* onlyFile(userId);
      assert.equal((yield* Effect.flip(install))._tag, "InstalledSkillNameTaken");

      const refused = [...blobs.objects.keys()].filter((key) => key !== kept);

      const tombstoned = yield* Database.use((db) =>
        db.select({ key: attachmentBlobTombstone.key }).from(attachmentBlobTombstone),
      );

      assert.equal(refused.length, 1);
      assert.deepEqual(
        tombstoned.map(({ key }) => key),
        refused,
      );
    }),
  );
});
