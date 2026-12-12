import { APP_HOME_LINK, IOS_APP_HOME_LINK } from "@repo/features/link-home";
import { LINK_PLATFORM, OPEN_IN_APP, OPEN_IN_MAC_APP } from "@repo/features/link-open";
import { describe, expect, it } from "vitest";
import { openNativeApp } from "../src/open-app";

describe("openNativeApp", () => {
  it("offers Open in Vespin on iOS and Open in the Mac app on Mac", () => {
    expect(openNativeApp(LINK_PLATFORM.IOS)).toEqual({
      label: OPEN_IN_APP,
      href: IOS_APP_HOME_LINK,
    });
    expect(openNativeApp(LINK_PLATFORM.MAC)).toEqual({
      label: OPEN_IN_MAC_APP,
      href: APP_HOME_LINK,
    });
    expect(openNativeApp(LINK_PLATFORM.OTHER)).toBeUndefined();
  });
});
