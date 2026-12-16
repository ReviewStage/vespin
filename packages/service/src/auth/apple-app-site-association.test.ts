import { ConfigProvider, Schema } from "effect";
import { HttpRouter } from "effect/http";
import { describe, expect, it } from "vitest";
import {
  APPLE_APP_SITE_ASSOCIATION,
  appleAppSiteAssociationApp,
} from "./apple-app-site-association.js";

const AssociationBody = Schema.Struct({
  applinks: Schema.Struct({
    details: Schema.Array(
      Schema.Struct({
        appIDs: Schema.Array(Schema.String),
        components: Schema.Array(
          Schema.Struct({
            "/": Schema.String,
            exclude: Schema.optionalKey(Schema.Boolean),
          }),
        ),
      }),
    ),
  }),
});

describe("appleAppSiteAssociationApp", () => {
  it("serves the association with public one-hour caching and task agent links", async () => {
    const config = ConfigProvider.layer(
      ConfigProvider.fromUnknown({
        APPLE_TEAM_ID: "TEAM123456",
        IOS_BUNDLE_ID: "dev.vespin.ios",
      }),
    );

    const { handler, dispose } = HttpRouter.toWebHandler(
      appleAppSiteAssociationApp().pipe(HttpRouter.provideRequest(config)),
      { disableLogger: true },
    );

    try {
      const response = await handler(
        new Request(`https://vespin.dev${APPLE_APP_SITE_ASSOCIATION.ROUTE}`),
      );

      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("public, max-age=3600");
      expect(response.headers.get("content-type")).toContain("application/json");

      const body = Schema.decodeUnknownSync(AssociationBody)(await response.json());

      expect(body.applinks.details[0]?.appIDs).toEqual(["TEAM123456.dev.vespin.ios"]);
      const components = body.applinks.details[0]?.components ?? [];

      expect(components.some((component) => component["/"] === "/*/task/*/agent/*")).toBe(true);
      expect(components.some((component) => component["/"] === "/*/task/*/agent/*/message/*")).toBe(
        true,
      );
    } finally {
      await dispose();
    }
  });
});
