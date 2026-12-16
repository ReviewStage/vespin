import { Schema as EffectSchema } from "effect";
import type { FileChip } from "./attachment-model.js";

const PAGE_PICTURE_TYPE = "app-page-picture";

const UNNAMED_PICTURE = "Picture";

const PICTURE_TYPES = "png|jpeg|gif|webp|avif|bmp|svg\\+xml";

const PICTURE_ADDRESS = new RegExp(`^data:(image/(?:${PICTURE_TYPES}))[;,]`, "iu");

export const pagePicturePressSchema = EffectSchema.Struct({
  type: EffectSchema.Literal(PAGE_PICTURE_TYPE),
  pictures: EffectSchema.Array(
    EffectSchema.Struct({ src: EffectSchema.String, alt: EffectSchema.String }),
  ),
  at: EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0)),
});

export type PagePicturePress = typeof pagePicturePressSchema.Type;

export interface PagePictures {
  readonly files: readonly FileChip[];
  readonly at: number;
}

function chipOf(src: string, alt: string): FileChip | undefined {
  const mediaType = PICTURE_ADDRESS.exec(src)?.[1]?.toLowerCase();

  if (mediaType === undefined) return undefined;
  const name = alt.trim();

  return { name: name === "" ? UNNAMED_PICTURE : name, mediaType, url: src, alt: name };
}

export function pagePicturesOf(press: PagePicturePress): PagePictures | undefined {
  const pressed = press.pictures[press.at];

  if (pressed === undefined || chipOf(pressed.src, pressed.alt) === undefined) return undefined;

  const shown = press.pictures.flatMap((picture, at) => {
    const chip = chipOf(picture.src, picture.alt);

    return chip === undefined ? [] : [{ chip, at }];
  });

  return {
    files: shown.map(({ chip }) => chip),
    at: shown.findIndex(({ at }) => at === press.at),
  };
}

export const PAGE_PICTURE_SCRIPT = `(() => {
  "use strict";
  const TYPE = ${JSON.stringify(PAGE_PICTURE_TYPE)};
  const PICTURE = new RegExp(${JSON.stringify(`^data:image/(?:${PICTURE_TYPES})[;,]`)}, "i");
  const PRESSABLE = "a[href], area[href], button, label, summary, [role=button], [role=link]";

  const addressOf = (image) => image.currentSrc || image.src;
  const opens = (image) => PICTURE.test(addressOf(image)) && image.closest(PRESSABLE) === null;

  addEventListener("click", (event) => {
    const image = event.target instanceof Element ? event.target.closest("img") : null;
    if (event.button !== 0 || image === null || !opens(image)) return;
    const last = (back) => {
      if (back !== event) return;
      removeEventListener("click", last);
      if (event.defaultPrevented) return;
      const shown = [...document.images].filter(opens);
      const pictures = shown.map((each) => ({ src: addressOf(each), alt: each.alt }));
      parent.postMessage({ type: TYPE, pictures, at: shown.indexOf(image) }, "*");
    };
    addEventListener("click", last);
    setTimeout(() => removeEventListener("click", last), 0);
  }, true);
})();`;
