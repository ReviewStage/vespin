import { createFileTreeIconResolver, getBuiltInSpriteSheet } from "@pierre/trees";
import type { FileTreeModule, FileTypeIcon } from "./contract.js";

const ICON_SET = "complete";

const FILE_ICON = {
  SLOT: "file-tree-icon-file",
  DEFAULT_TYPE: "default",
} as const;

const iconResolver = createFileTreeIconResolver(ICON_SET);

let spriteSheet: HTMLElement | undefined;

function fileIcon(name: string): FileTypeIcon {
  if (spriteSheet === undefined) {
    spriteSheet = document.createElement("div");
    spriteSheet.setAttribute("aria-hidden", "true");
    spriteSheet.style.position = "absolute";
    spriteSheet.style.width = "0";
    spriteSheet.style.height = "0";
    spriteSheet.style.overflow = "hidden";
    spriteSheet.innerHTML = getBuiltInSpriteSheet(ICON_SET);
  }

  if (!spriteSheet.isConnected) document.body.append(spriteSheet);
  const icon = iconResolver.resolveIcon(FILE_ICON.SLOT, name);

  return { symbol: icon.name, type: icon.token ?? FILE_ICON.DEFAULT_TYPE };
}

export const fileTree: FileTreeModule = { fileIcon };
