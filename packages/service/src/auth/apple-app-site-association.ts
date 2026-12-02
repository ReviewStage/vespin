import { type AppLinkComponent, IOS_APP_LINK_COMPONENTS } from "@repo/features/ios-app-links";
import { HTTP_METHOD } from "@repo/wire";
import { Config, Effect, Layer, Option } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { text } from "../core.js";
import { HOSTED_REFUSAL, hostedNotFoundRoute, hostedRefusing } from "../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";

export const APPLE_APP_ENVIRONMENT = {
  TEAM_ID: "APPLE_TEAM_ID",
  IOS_BUNDLE_ID: "IOS_BUNDLE_ID",
} as const;

export const IOS_BUNDLE_ID_DEFAULT = "dev.vespin.ios";

export const APPLE_APP_SITE_ASSOCIATION = {
  PATH: "/.well-known/apple-app-site-association",
  ROUTE: "/api/ios/app-site-association",
} as const;

const ASSOCIATION_CONTENT_TYPE = "application/json";

const ASSOCIATION_HEADERS = {
  "x-content-type-options": "nosniff",
  "cache-control": "no-store",
} as const;

interface AssociatedApp {
  readonly teamId: string;
  readonly bundleId: string;
}

interface AppleAppSiteAssociation {
  readonly applinks: {
    readonly details: readonly {
      readonly appIDs: readonly string[];
      readonly components: readonly AppLinkComponent[];
    }[];
  };
  readonly webcredentials: { readonly apps: readonly string[] };
  readonly activitycontinuation: { readonly apps: readonly string[] };
}

function appId(app: AssociatedApp): string {
  return `${app.teamId}.${app.bundleId}`;
}

function appleAppSiteAssociation(app: AssociatedApp): AppleAppSiteAssociation {
  const id = appId(app);

  return {
    applinks: {
      details: [
        {
          appIDs: [id],
          components: IOS_APP_LINK_COMPONENTS,
        },
      ],
    },
    webcredentials: { apps: [id] },
    activitycontinuation: { apps: [id] },
  };
}

const associatedApp: Effect.Effect<Option.Option<AssociatedApp>> = Config.all({
  teamId: Config.option(Config.String(APPLE_APP_ENVIRONMENT.TEAM_ID)),
  bundleId: Config.option(Config.String(APPLE_APP_ENVIRONMENT.IOS_BUNDLE_ID)),
}).pipe(
  Effect.orElseSucceed(() => ({ teamId: Option.none<string>(), bundleId: Option.none<string>() })),
  Effect.map(({ teamId, bundleId }) => {
    const team = text(Option.getOrUndefined(teamId));

    if (team === undefined) return Option.none();

    return Option.some({
      teamId: team,
      bundleId: text(Option.getOrUndefined(bundleId)) ?? IOS_BUNDLE_ID_DEFAULT,
    });
  }),
);

const associationEndpoint = Effect.gen(function* () {
  const incoming = yield* HttpServerRequest.HttpServerRequest;

  if (incoming.method !== HTTP_METHOD.GET) {
    return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
  }

  const app = yield* associatedApp;

  if (Option.isNone(app)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return HttpServerResponse.text(JSON.stringify(appleAppSiteAssociation(app.value)), {
    contentType: ASSOCIATION_CONTENT_TYPE,
    headers: ASSOCIATION_HEADERS,
  });
});

export function appleAppSiteAssociationApp(): WebRoutes<never> {
  return Layer.mergeAll(
    HttpRouter.add(
      ANY_METHOD,
      APPLE_APP_SITE_ASSOCIATION.ROUTE,
      hostedRefusing(associationEndpoint),
    ),
    hostedNotFoundRoute,
  );
}
