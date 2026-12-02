// file-type-look.test.ts -- a file takes the type the window's file tree gives its name, so its icon on the phone is the desktop's.

import { describe, expect, it } from "vitest";
import { fileType, fileTypeAsset } from "./file-type-look.js";

describe("a file's type", () => {
  // Note that the regression this catches is a rule order unlike the tree's, which would ink a TSX file as TypeScript or a .gitignore as a page.
  it("is its whole name's, then its extension's, the complete set's override first, and a page where nothing names it", () => {
    expect(fileType("src/members/invite.ts")).toBe("typescript");
    expect(fileType("src/App.TSX")).toBe("react");
    expect(fileType("repo/.gitignore")).toBe("git");
    expect(fileType("Dockerfile")).toBe("docker");
    expect(fileType("notes")).toBe("default");
    expect(fileType("constructor")).toBe("default");
  });

  it("names its icon in the catalog's folder of type icons", () => {
    expect(fileTypeAsset("README.md")).toBe("FileTypeIcons/markdown");
  });
});
