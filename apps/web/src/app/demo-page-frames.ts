import { demoPagePath, type FramedPage, PAGE_IN_MAC_APP_PATH } from "@repo/features/page-frame";
import { FIXTURE_PAGE_VERSIONS } from "@repo/host/fixture-stage";

export function demoPageFrameUrl(page: FramedPage): string {
  const built = FIXTURE_PAGE_VERSIONS.some(
    ({ id, version }) => id === page.pageId && version === page.version,
  );

  return new URL(
    built ? demoPagePath(page.pageId, page.version) : PAGE_IN_MAC_APP_PATH,
    location.origin,
  ).href;
}
