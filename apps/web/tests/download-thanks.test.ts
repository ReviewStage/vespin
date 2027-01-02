// @vitest-environment jsdom
import { DESKTOP_DOWNLOAD_URL } from "@repo/features/desktop-download";
import { afterEach, expect, test, vi } from "vitest";
import { renderPrerenderedPages, renderSitemap } from "../src/entry-server";

const THANKS_PATH = "/download/thanks";

function drawn(file: string): Document {
  const markup = renderPrerenderedPages().find((page) => page.file === file)?.markup ?? "";

  return new DOMParser().parseFromString(`<div id="root">${markup}</div>`, "text/html");
}

function linkNamed(page: Document, name: string): string | null | undefined {
  return [...page.querySelectorAll("a")]
    .find((link) => link.textContent?.trim() === name)
    ?.getAttribute("href");
}

afterEach(() => vi.unstubAllGlobals());

test("every Download button on the home page opens the thank-you page", () => {
  const downloads = [...drawn("index.html").querySelectorAll("a")].filter((link) =>
    link.textContent?.trim().startsWith("Download"),
  );

  expect(downloads).toHaveLength(3);

  for (const link of downloads) expect(link.getAttribute("href")).toBe(THANKS_PATH);
});

test("the thank-you page starts the Mac download once, links it again, and stays out of the sitemap", async () => {
  const assign = vi.fn();
  vi.stubGlobal("location", { href: `https://vespin.dev${THANKS_PATH}`, assign });
  document.body.innerHTML = drawn("download/thanks.html").body.innerHTML;

  await import("../src/download-thanks");
  window.dispatchEvent(new Event("load"));
  await vi.waitFor(() => expect(assign).toHaveBeenCalled());

  expect(assign.mock.calls).toEqual([[DESKTOP_DOWNLOAD_URL]]);
  expect(linkNamed(document, "Download again")).toBe(DESKTOP_DOWNLOAD_URL);
  expect(renderSitemap().xml).not.toContain(THANKS_PATH);
});
