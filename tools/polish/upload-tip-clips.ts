import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { put } from "@vercel/blob";
import { TIP_CLIP_CDN_PREFIX } from "../../packages/panel/src/tips/tip-clips.ts";
import { THEMES } from "./driver.ts";
import { REPOSITORY_ROOT } from "./see-fixture.ts";
import {
  escapeRegExp,
  TIP_CLIP_BUDGET_BYTES,
  TIP_CLIP_KIND,
  TIP_CLIPS_DIR,
  type TipClipKind,
  tipClipFile,
} from "./tip-clip-budget.ts";
import { recipesNamed } from "./tip-recipes.ts";

const BLOB_CACHE_MAX_AGE_SECONDS = 31_536_000;
const BLOB_PATH_PREFIX = "tip-clips/";
const HASH_LENGTH = 12;
const TOKEN_ENV = "PUBLIC_ASSETS_READ_WRITE_TOKEN";

const MANIFEST_FILE = path.join(
  REPOSITORY_ROOT,
  "packages",
  "panel",
  "src",
  "tips",
  "tip-clips.ts",
);

const CONTENT_TYPE: Readonly<Record<TipClipKind, string>> = {
  [TIP_CLIP_KIND.VIDEO]: "video/mp4",
  [TIP_CLIP_KIND.POSTER]: "image/webp",
};

const USAGE = `usage: tsx tools/polish/upload-tip-clips.ts [tip-id ...]

Uploads recorded clips from ${path.relative(REPOSITORY_ROOT, TIP_CLIPS_DIR)} to the public
vespin-public-assets Vercel Blob store using ${TOKEN_ENV}
(from \`vercel env pull --environment=development\`) and updates
${path.relative(REPOSITORY_ROOT, MANIFEST_FILE)}.`;

function hashOf(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex").slice(0, HASH_LENGTH);
}

export async function uploadTipClips(
  ids: readonly string[],
  dir: string = TIP_CLIPS_DIR,
): Promise<void> {
  const token = process.env[TOKEN_ENV];

  if (token === undefined || token.trim().length === 0) {
    throw new Error(
      `${TOKEN_ENV} is not set. Run \`vercel env pull --environment=development\` and export ${TOKEN_ENV} first.`,
    );
  }

  const recipes = recipesNamed(ids);
  let manifest = readFileSync(MANIFEST_FILE, "utf8");
  let uploaded = 0;

  for (const { id } of recipes) {
    for (const theme of THEMES) {
      for (const kind of Object.values(TIP_CLIP_KIND)) {
        const localName = tipClipFile(id, theme, kind);
        const localPath = path.join(dir, localName);

        if (!existsSync(localPath)) {
          throw new Error(
            `${path.relative(REPOSITORY_ROOT, localPath)} is missing: record it with \`pnpm tips:clips ${id}\``,
          );
        }

        const bytes = readFileSync(localPath);
        const budget = TIP_CLIP_BUDGET_BYTES[kind];

        if (bytes.length > budget) {
          throw new Error(
            `${localName} is ${Math.ceil(bytes.length / 1024)} KB, over its ${Math.ceil(budget / 1024)} KB budget`,
          );
        }

        const hashedName = `${id}.${theme}.${hashOf(bytes)}.${kind}`;

        const result = await put(`${BLOB_PATH_PREFIX}${hashedName}`, bytes, {
          access: "public",
          addRandomSuffix: false,
          allowOverwrite: true,
          cacheControlMaxAge: BLOB_CACHE_MAX_AGE_SECONDS,
          contentType: CONTENT_TYPE[kind],
          token,
        });

        const expectedUrl = `${TIP_CLIP_CDN_PREFIX}${hashedName}`;

        if (result.url !== expectedUrl) {
          throw new Error(
            `${TOKEN_ENV} uploaded to ${result.url}, expected ${expectedUrl}; check that ${TOKEN_ENV} belongs to vespin-public-assets`,
          );
        }

        const existingPattern = new RegExp(
          `${escapeRegExp(id)}\\.${theme}\\.[0-9a-f]{${HASH_LENGTH}}\\.${kind}`,
          "g",
        );

        if (!existingPattern.test(manifest)) {
          throw new Error(
            `Could not find existing entry for ${id}.${theme}.*.${kind} in ${path.relative(REPOSITORY_ROOT, MANIFEST_FILE)}`,
          );
        }

        manifest = manifest.replace(existingPattern, hashedName);
        process.stdout.write(`${localName}\t${result.url}\n`);
        uploaded += 1;
      }
    }
  }

  writeFileSync(MANIFEST_FILE, manifest, "utf8");
  process.stdout.write(
    `uploaded ${uploaded} file(s) and updated ${path.relative(REPOSITORY_ROOT, MANIFEST_FILE)}\n`,
  );
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { help: { type: "boolean", default: false } },
  });

  if (values.help) {
    process.stdout.write(`${USAGE}\n`);

    return;
  }

  await uploadTipClips(positionals);
}

const isEntrypoint =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) await main();
