import { expect, test } from "vitest";
import { changelogFeed, changelogRoutes } from "../src/changelog-releases";
import { withPageHead } from "../src/page-head";
import { parseReleases } from "../src/site-markdown";

const TEMPLATE = [
  "<!doctype html>",
  "<html><head>",
  "<title>Changelog — Vespin</title>",
  '<meta name="description" content="Default" />',
  '<meta property="og:title" content="Default" />',
  '<meta name="twitter:title" content="Default" />',
  '<meta property="og:description" content="Default" />',
  '<meta name="twitter:description" content="Default" />',
  '<meta property="og:url" content="https://vespin.dev/changelog" />',
  '<link rel="canonical" href="https://vespin.dev/changelog" />',
  '<meta property="og:image" content="https://vespin.dev/og-card.png" />',
  '<meta property="og:image:width" content="1200" />',
  '<meta property="og:image:height" content="630" />',
  '<meta property="og:image:alt" content="Default" />',
  '<meta name="twitter:image" content="https://vespin.dev/og-card.png" />',
  '<meta name="twitter:image:alt" content="Default" />',
  "</head><body></body></html>",
].join("\n");

const BLOB_URL =
  "https://example123.public.blob.vercel-storage.com/changelog/0.66.0/shot.0123456789ab.png";

test("withPageHead keeps absolute Vercel Blob URLs intact and resolves relative paths against the page origin", () => {
  const withBlob = withPageHead(
    TEMPLATE,
    {
      title: "Vespin 0.66.0 — Changelog",
      description: "New feature.",
      url: "https://vespin.dev/changelog/0.66.0",
      image: { src: BLOB_URL, alt: "Release shot" },
    },
    undefined,
  );

  expect(withBlob).toContain(`<meta property="og:image" content="${BLOB_URL}" />`);
  expect(withBlob).toContain(`<meta name="twitter:image" content="${BLOB_URL}" />`);
  expect(withBlob).not.toContain("og:image:width");
  expect(withBlob).not.toContain("og:image:height");

  const withRelative = withPageHead(
    TEMPLATE,
    {
      title: "Vespin 0.65.0 — Changelog",
      description: "Older feature.",
      url: "https://vespin.dev/changelog/0.65.0",
      image: { src: "/changelog/0.65.0/shot.png", alt: "Older shot" },
    },
    { width: 1600, height: 1000 },
  );

  expect(withRelative).toContain(
    '<meta property="og:image" content="https://vespin.dev/changelog/0.65.0/shot.png" />',
  );
  expect(withRelative).toContain(
    '<meta name="twitter:image" content="https://vespin.dev/changelog/0.65.0/shot.png" />',
  );
  expect(withRelative).toContain('<meta property="og:image:width" content="1600" />');
  expect(withRelative).toContain('<meta property="og:image:height" content="1000" />');
});

test("changelog markdown parsing, routes, and RSS feed preserve absolute Vercel Blob image URLs", () => {
  const markdown = [
    "# Changelog",
    "",
    "## 0.66.0 — 2026-12-18",
    "",
    "### Public asset uploads",
    "",
    "Changelog screenshots now load from Vercel Blob.",
    "",
    `![Release shot](${BLOB_URL})`,
  ].join("\n");

  const releases = parseReleases(markdown);
  expect(releases).toHaveLength(1);
  expect(releases[0]?.image).toEqual({ src: BLOB_URL, alt: "Release shot" });
  expect(releases[0]?.html).toContain(`src="${BLOB_URL}"`);
  expect(releases[0]?.html).toContain(`href="${BLOB_URL}"`);

  const releaseRoute = changelogRoutes(releases).find(
    (route) => route.path === "/changelog/0.66.0",
  );

  expect(releaseRoute?.head.image).toEqual({ src: BLOB_URL, alt: "Release shot" });

  const feed = changelogFeed(releases);
  expect(feed).toContain(`src="${BLOB_URL}"`);
  expect(feed).not.toContain(`https://vespin.dev${BLOB_URL}`);
});
