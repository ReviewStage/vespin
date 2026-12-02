import { managerFacePictureApp } from "@repo/service/slack/manager-face-picture-app";
import { managerFacePictureSvg } from "@repo/ui/manager-face-picture";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm";
import { routeFromHttpRouter } from "../../route-effect.js";

await initWasm(resvgWasm);

function rasterize(svg: string): Uint8Array {
  const resvg = new Resvg(svg);

  try {
    const rendered = resvg.render();

    try {
      return rendered.asPng();
    } finally {
      rendered.free();
    }
  } finally {
    resvg.free();
  }
}

export default routeFromHttpRouter(
  managerFacePictureApp({ draw: managerFacePictureSvg, rasterize }),
);
