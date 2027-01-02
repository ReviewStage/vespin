import {
  PRODUCT_FILE_PROTECTION,
  PRODUCT_KEPT_OPENED,
  PRODUCT_LAUNCHED_IN,
  PRODUCT_PROTECTED_DATA,
  PRODUCT_SURFACE_EVENT,
} from "@repo/features/analytics";
import { expect, it, vi } from "vitest";

const FILE = "/state/accounts/account-1/kept.sqlite";

it.each([PRODUCT_LAUNCHED_IN.FRONT, PRODUCT_LAUNCHED_IN.BACKGROUND])(
  "counts only the first kept open of a launch in %s",
  async (launchedIn) => {
    vi.resetModules();
    const { countKeptOpenWith, keptOpenBegunOn } = await import("./kept-open.js");
    const counted: unknown[] = [];

    const begun = keptOpenBegunOn({
      launchedIn,
      protectedDataAvailable: async () => true,
      protectionOf: () => "NSFileProtectionCompleteUntilFirstUserAuthentication",
    });

    begun(FILE)(PRODUCT_KEPT_OPENED.FAILED);
    begun(FILE)(PRODUCT_KEPT_OPENED.OPENED);
    countKeptOpenWith((name, properties) => counted.push({ name, properties }));
    await vi.waitFor(() => expect(counted).not.toEqual([]));
    countKeptOpenWith((name, properties) => counted.push({ name, properties }));

    expect(counted).toEqual([
      {
        name: PRODUCT_SURFACE_EVENT.KEPT_OPEN,
        properties: {
          file_protection: PRODUCT_FILE_PROTECTION.UNTIL_FIRST_UNLOCK,
          protected_data: PRODUCT_PROTECTED_DATA.AVAILABLE,
          kept_opened: PRODUCT_KEPT_OPENED.FAILED,
          launched_in: launchedIn,
        },
      },
    ]);
  },
);
