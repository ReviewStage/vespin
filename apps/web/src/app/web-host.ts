import { FEATURE_FLAG } from "@repo/features/feature-flags";
import type { LinkPlatform } from "@repo/features/link-open";
import { PAGE_IN_MAC_APP_PATH } from "@repo/features/page-frame";
import { WindowPushes } from "@repo/host/act-port";
import type { AppBridge, PushPayloadFor } from "@repo/host/bridge";
import { createInProcessBridge } from "@repo/host/client";
import type { ActPortClient } from "@repo/host/contract";
import type { DuplicateGatewayMethod, DuplicateHostAct } from "@repo/host/effect";
import { pageHeard, WebClientTag, webHostLayer } from "@repo/host/web-host";
import { memoryStorage, tabStorage } from "@repo/host/web-store";
import type { AppPlatform } from "@repo/panel/app-platform";
import { inviteFromDemo } from "@repo/panel/demo-invite";
import { isDemoRun } from "@repo/panel/demo-run";
import { installFlagClient } from "@repo/panel/feature-flags";
import { fixtureFlagClient } from "@repo/panel/feature-flags-fixture";
import { openStagedBrowserLive } from "@repo/panel/staged-browser-live";
import type { RouterHistory } from "@tanstack/react-router";
import { Context, Effect, Layer } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { type SignInLeft, type TabPage, tabPage } from "./tab-page";
import type { WebFixture } from "./web-fixture";
import { webDeploymentCommit } from "./web-sentry";

export interface WebHost {
  readonly bridge: (client: ActPortClient) => Promise<AppBridge>;
  readonly actPort: MessagePort;
  readonly actPortClient: (client: ActPortClient) => ActPortClient;
  readonly platform: AppPlatform;
}

export class WebHostTag extends Context.Service<WebHostTag, WebHost>()("@repo/web/WebHost") {}

export interface WebHostOptions {
  readonly httpClient: Layer.Layer<HttpClient.HttpClient>;
  readonly fork: (effect: Effect.Effect<void>) => void;
  readonly linkPlatform?: LinkPlatform;
  readonly history: RouterHistory;
  readonly fixture?: WebFixture | undefined;
}

const SIGN_IN_LEFT_KEY = "app.host.signInLeft";

function keepSignInLeft(): void {
  try {
    window.sessionStorage.setItem(SIGN_IN_LEFT_KEY, "1");
  } catch {}
}

function takeSignInLeft(): boolean {
  try {
    const left = window.sessionStorage.getItem(SIGN_IN_LEFT_KEY) !== null;
    window.sessionStorage.removeItem(SIGN_IN_LEFT_KEY);

    return left;
  } catch {
    return false;
  }
}

export const signInLeft: SignInLeft = { keep: keepSignInLeft, take: takeSignInLeft };

const report = (message: string): void => {
  console.warn(message);
};

function platformFor(tab: TabPage, fixture: WebFixture | undefined): AppPlatform {
  if (fixture === undefined) return tab.platform;

  const publicDemo = isDemoRun({
    profile: fixture.profile,
    fixtureMode: true,
    fixtureStage: fixture.stage,
  });

  return {
    ...tab.platform,
    applySessionReplay: () => undefined,
    pageFrameUrl: () => new URL(PAGE_IN_MAC_APP_PATH, location.origin).href,
    openBrowserLive: openStagedBrowserLive,
    ...(publicDemo ? { openGitHub: inviteFromDemo } : undefined),
  };
}

export function composeWeb(
  options: WebHostOptions,
): Layer.Layer<WebHostTag, DuplicateGatewayMethod | DuplicateHostAct> {
  const { httpClient, fork, linkPlatform, history, fixture } = options;

  return Layer.unwrap(
    Effect.gen(function* () {
      const heard = pageHeard();
      const { filesChanged, ...tells } = heard.tells;
      const storage = fixture === undefined ? tabStorage() : memoryStorage();

      const tab = yield* tabPage({
        history,
        storage,
        linkPlatform,
        signInLeft,
        tells: { ...tells, storedElsewhere: filesChanged },
      });

      let events: { readonly onShowLink: (link: PushPayloadFor<"onShowLink">) => void } | undefined;

      const served = Layer.effect(
        WebHostTag,
        Effect.gen(function* () {
          const { state, snapshot, servesActs } = yield* WebClientTag;

          const made = yield* createInProcessBridge({
            state,
            windowFacts: () => snapshot().window,
            reports: { notifyReady: tab.notifyReady },
            report,
          });

          events = made.events;
          const acts = new MessageChannel();
          yield* servesActs(acts.port2, new WindowPushes());

          if (fixture !== undefined) {
            installFlagClient(fixtureFlagClient([FEATURE_FLAG.MANAGER_SIDEBAR]));
          }

          return {
            bridge: async () => made.bridge,
            actPort: acts.port1,
            actPortClient: tab.actPortClient,
            platform: platformFor(tab, fixture),
          };
        }),
      );

      return webHostLayer(
        {
          run: { origin: location.origin, appVersion: webDeploymentCommit(), fixture },
          page: tab.page,
          heard,
          storage,
          httpClient,
          fork,
          openPlace: (place) => {
            window.focus();
            events?.onShowLink({ workspace: "", place });
          },
          report,
        },
        served,
      );
    }),
  );
}
