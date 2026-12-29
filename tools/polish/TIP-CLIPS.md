# Sidebar tip clips

Sidebar tip clips (`.mp4` loops and `.webp` posters in light and dark themes)
are hosted on the public `vespin-public-assets` Vercel Blob store
(`store_IaomuBPshW77mZXR`) with content-hashed filenames and 1-year immutable
caching. Do not commit clip binaries under `packages/panel/src/tips/clips/`.

## Re-recording and uploading clips

1. Pull the store token into your environment:

   ```sh
   vercel env pull --environment=development
   set -a && source .env.local && set +a
   ```

2. Record and upload one or more tips (omit tip IDs to run all of them):

   ```sh
   pnpm tips:clips --upload command-palette
   ```

   To record locally under `artifacts/tip-clips/` first and upload separately:

   ```sh
   pnpm tips:clips command-palette
   tsx tools/polish/upload-tip-clips.ts command-palette
   ```

   `slack-managers` is a motion graphic, not a recording. Its composition is
   `tools/polish/tip-motion.tsx`: the app's own message components and stylesheet,
   rendered with HyperFrames by the same command.

3. Commit the updated `packages/panel/src/tips/tip-clips.ts` manifest.
