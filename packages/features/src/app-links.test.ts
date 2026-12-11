import { describe, expect, it } from "vitest";
import { APP_LINK_CLAIM, appLinkClaim } from "./app-links.js";

describe("appLinkClaim", () => {
  it.each([
    { name: "the release app", packaged: true, claimsLinks: true, claim: APP_LINK_CLAIM.CLAIM },
    {
      name: "a packaged flavor beside it",
      packaged: true,
      claimsLinks: false,
      claim: APP_LINK_CLAIM.LEAVE,
    },
  ])("$name takes $claim", ({ packaged, claimsLinks, claim }) => {
    expect(appLinkClaim({ packaged, live: true, claimsLinks })).toBe(claim);
  });
});
