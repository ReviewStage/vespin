import { managerFacePictureApp } from "@repo/service/slack/manager-face-picture-app";
import { managerFacePictureSvg } from "@repo/ui/manager-face-picture";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm";
import { routeFromHttpRouter } from "../../route-effect.js";

/**
 * A Manager's face as a PNG anyone may fetch, the picture Slack shows beside
 * a Manager's post (GET). The logic lives in
 * `packages/service/src/slack/manager-face-picture-app.ts`; this file hands
 * it the face's drawing (`@repo/ui/manager-face-picture`) and resvg, whose
 * WebAssembly the function's bundle inlines (`server/function-bundles.ts`).
 */

await initWasm(resvgWasm);

export default routeFromHttpRouter(
  managerFacePictureApp({
    draw: managerFacePictureSvg,
    rasterize: (svg) => new Resvg(svg).render().asPng(),
  }),
);
