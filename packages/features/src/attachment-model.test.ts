import { describe, expect, it } from "vitest";
import { dataUrlMediaType, pictureFileName, sanitizeFileName } from "./attachment-model.js";

describe("dataUrlMediaType", () => {
  it.each([
    ["data:image/png;base64,AAAA", "image/png"],
    ["data:image/svg+xml,%3Csvg%3E", "image/svg+xml"],
    ["data:,plain", "application/octet-stream"],
    ["https://example.com/a.png", "application/octet-stream"],
  ])("reads %s as %s", (url, mediaType) => {
    expect(dataUrlMediaType(url)).toBe(mediaType);
  });
});

describe("pictureFileName", () => {
  it.each([
    ["Sign-in page", "image/png", "Sign-in page.png"],
    ["  Sign-in page ", "image/png", "Sign-in page.png"],
    ["", "image/png", "Picture.png"],
    ["  ", "image/webp", "Picture.webp"],
    ["Logo", "image/svg+xml", "Logo.svg"],
    [String.raw`a/b\c:d`, "image/jpeg", "a-b-c-d.jpeg"],
  ])("names %j of type %s %j", (label, mediaType, name) => {
    expect(pictureFileName(label, mediaType)).toBe(name);
  });
});

describe("sanitizeFileName", () => {
  it("replaces separators and keeps the name's own extension", () => {
    expect(sanitizeFileName(String.raw`shots/a\b:c.tar.gz`)).toBe("shots-a-b-c.tar.gz");
  });
});
