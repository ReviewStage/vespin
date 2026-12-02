/**
 * copy-feedback.tsx -- the window's copy acts: the shell's clipboard for a `CopyButton`, and a toast for a copy made from a menu.
 *
 * Every copy goes to the shell's clipboard (`appPlatform().copyText`,
 * `copyRich` for a draft's rich text, or `copyImage` for a picture, drawn as a PNG where it is not one). A copy
 * button answers on itself (`CopyButton` in `@repo/ui`), handed the act
 * here; a copy made from a menu has no button left to answer on once the
 * menu closes, so it is answered with the window's toast (`toast.tsx`)
 * instead.
 */

import { LINK_MENU_WORDS } from "@repo/features/link-menu-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { STATUS_TONE } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { appPlatform } from "./app-platform.js";
import { useToast } from "./toast.js";

/** What every item that copies an app link is called, wherever it stands, and what its toast says once the clipboard took it. */
export const LINK_COPY = {
  LABEL: LINK_MENU_WORDS.COPY,
  COPIED: LINK_MENU_WORDS.COPIED,
} as const;

/** What a copy's toast says when the clipboard refused it. */
const COPY_FAILED_NOTE = "Could not copy to the clipboard. Try again.";

/**
 * The window's last menu copy, counted, so only its answer reaches the one
 * toast: a slower clipboard answering an earlier copy says nothing.
 */
let latestMenuCopy = 0;

/** A PNG's `data:` address, its bytes in base64 up to any fragment. */
const PNG_DATA_URL = /^data:image\/png;base64,([^#]+)/u;

/**
 * The picture at `url` as a PNG's bytes in base64, the one shape every
 * clipboard takes a picture in: a PNG's own bytes as they are, and any
 * other picture drawn again as one.
 */
async function pngBase64Of(url: string): Promise<string> {
  const own = PNG_DATA_URL.exec(url)?.[1];

  if (own !== undefined) return own;
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");

  if (context === null) throw new Error("No canvas to draw the picture on.");
  context.drawImage(image, 0, 0);

  return canvas.toDataURL("image/png").replace(/^data:image\/png;base64,/u, "");
}

/** The copy act a `@repo/ui` copy button is handed: the words on the shell's clipboard, a refusal rejecting. */
export function copyThroughShell(words: string): Promise<void> {
  return appPlatform().copyText(words);
}

/** The copy act a `@repo/ui` draft card is handed: its words on the shell's clipboard as rich text, a refusal rejecting. */
export function copyRichThroughShell(rich: {
  readonly html: string;
  readonly text: string;
}): Promise<void> {
  return appPlatform().copyRich(rich);
}

/** A picture copied alone from words, the one at `url` once read, put on the shell's clipboard beside the words its copy wrote, so it pastes as the picture where a field takes only pictures; a refusal rejecting. */
export function copyPictureWithWordsThroughShell(
  words: { readonly html: string; readonly text: string },
  url: Promise<string>,
): Promise<void> {
  return appPlatform().copyRich({ ...words, png: url.then(pngBase64Of) });
}

/** The copy act a `@repo/ui` copy button is handed for a picture: the one at `url` on the shell's clipboard, a refusal rejecting. */
export function copyImageThroughShell(url: string): Promise<void> {
  return appPlatform().copyImage(pngBase64Of(url));
}

/**
 * Copies from a menu: hands the words to the shell's clipboard and says what came
 * of it in a toast reading `label` ("Description copied"), or the failure. `label` is the
 * app's own words, never a name, so the toast shows in a screen recording.
 */
export function useCopyToast(): (words: string, label: string) => void {
  const copied = useMenuCopy();

  return (words, label) => copied(() => copyThroughShell(words), label);
}

/** Copies a picture from a menu, as `useCopyToast` copies words: put on the clipboard as a copy button puts one, and said in a toast. */
export function useImageCopyToast(): (url: string, label: string) => void {
  const copied = useMenuCopy();

  return (url, label) => copied(() => copyImageThroughShell(url), label);
}

/** A menu's copy, said in a toast reading `label` once the clipboard answers, led by the link's glyph for a link and the copy's for the rest, or its failure; only the latest press's answer is said. */
export function useMenuCopy(): (copying: () => Promise<void>, label: string) => void {
  const show = useToast();

  return (copying, label) => {
    latestMenuCopy += 1;
    const press = latestMenuCopy;
    copying().then(
      () => {
        if (press !== latestMenuCopy) return;
        show({
          words: label,
          tone: STATUS_TONE.COMPLETE,
          glyph: label === LINK_COPY.COPIED ? GLYPH.LINK : GLYPH.COPY,
          replayUnmasked: true,
        });
      },
      (cause: unknown) => {
        if (press !== latestMenuCopy) return;
        show({
          words: COPY_FAILED_NOTE,
          tone: STATUS_TONE.DANGER,
          failure: { surface: FAILURE_SURFACE.COPY, cause },
          replayUnmasked: true,
        });
      },
    );
  };
}
