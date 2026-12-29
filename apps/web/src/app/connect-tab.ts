import { CUSTOM_MCP_AUTH } from "@repo/features/custom-mcp-wire";
import { isWebAddress } from "@repo/host/acts";
import {
  ACCOUNT_ASK_ACT_KIND,
  type ActPortCallContext,
  type ActPortClient,
  actPortContract,
  INTEGRATION_ACT_KIND,
  TASKS_ACT_KIND,
  WORKSPACE_ACT_KIND,
} from "@repo/host/contract";
import type { RouterHistory } from "@tanstack/react-router";
import {
  CONNECT_BOUND_MS,
  CONNECT_CHANNEL,
  CONNECT_SAID,
  forgetReturn,
  markHandoff,
  rememberReturn,
  saying,
} from "../connect-return";

interface ConnectTab {
  readonly closed: boolean;
  readonly close: () => void;
  readonly location: { readonly replace: (url: string) => void };
  readonly sessionStorage: Pick<Storage, "setItem">;
}

export interface ConnectBrowser {
  readonly openEmptyTab: () => ConnectTab | null;
  readonly navigate: (url: string) => void;
  readonly leave: (go: () => void) => void;
  readonly address: () => string;
  readonly openLink: (url: string) => void;
}

interface PressOptions {
  readonly signal?: AbortSignal | undefined;
  readonly lastEventId?: string | undefined;
  readonly context?: ActPortCallContext;
}

export interface ConnectTabs {
  readonly portClient: (client: ActPortClient) => ActPortClient;
  readonly open: (url: string, press?: string) => void;
  readonly listen: () => () => void;
}

export function connectTabs(browser: ConnectBrowser): ConnectTabs {
  const waiting = new Map<string, ConnectTab | null>();
  const handedOff = new Map<string, number>();

  const dropAbandoned = (): void => {
    const now = Date.now();

    for (const [made, at] of handedOff) if (now - at > CONNECT_BOUND_MS) handedOff.delete(made);
  };

  const press = <A>(
    options: PressOptions | undefined,
    go: (pressed: PressOptions) => Promise<A>,
  ): Promise<A> => {
    const id = crypto.randomUUID();
    const tab = browser.openEmptyTab();

    if (tab !== null) markHandoff(tab, id);
    waiting.set(id, tab);

    return go({ ...options, context: { ...options?.context, press: id } }).finally(() => {
      if (waiting.delete(id)) tab?.close();
    });
  };

  const portClient = (client: ActPortClient): ActPortClient => {
    const account = client[TASKS_ACT_KIND.GITHUB_CONNECT];
    const integration = client[INTEGRATION_ACT_KIND.INTEGRATIONS_CONNECT];
    const github = client[WORKSPACE_ACT_KIND.WORKSPACE_GITHUB_CONNECT];
    const slack = client[WORKSPACE_ACT_KIND.WORKSPACE_SLACK_BOT_INSTALL];
    const linear = client[WORKSPACE_ACT_KIND.WORKSPACE_LINEAR_INSTALL];
    const managerSlack = client[ACCOUNT_ASK_ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL];
    const memberSlack = client[ACCOUNT_ASK_ACT_KIND.SLACK_MEMBER_TOKEN_CONNECT];
    const billingSetup = client[WORKSPACE_ACT_KIND.WORKSPACE_BILLING_SETUP];
    const billingPortal = client[WORKSPACE_ACT_KIND.WORKSPACE_BILLING_PORTAL];
    const customMcpAdd = client[INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_ADD];
    const customMcpUpdate = client[INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_UPDATE];
    const customMcpSignIn = client[INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_SIGN_IN];

    // SAFETY: every procedure the contract names is read off the client, so this answers each one the client does.
    const procedures = Object.fromEntries(
      Object.keys(actPortContract).map((kind) => [kind, client[kind as keyof ActPortClient]]),
    ) as ActPortClient;

    return {
      ...procedures,
      [TASKS_ACT_KIND.GITHUB_CONNECT]: (input, options) =>
        press(options, (pressed) => account(input, pressed)),
      [INTEGRATION_ACT_KIND.INTEGRATIONS_CONNECT]: (input, options) =>
        press(options, (pressed) => integration(input, pressed)),
      [WORKSPACE_ACT_KIND.WORKSPACE_GITHUB_CONNECT]: (input, options) =>
        press(options, (pressed) => github(input, pressed)),
      [WORKSPACE_ACT_KIND.WORKSPACE_SLACK_BOT_INSTALL]: (input, options) =>
        press(options, (pressed) => slack(input, pressed)),
      [WORKSPACE_ACT_KIND.WORKSPACE_LINEAR_INSTALL]: (input, options) =>
        press(options, (pressed) => linear(input, pressed)),
      [ACCOUNT_ASK_ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL]: (input, options) =>
        press(options, (pressed) => managerSlack(input, pressed)),
      [ACCOUNT_ASK_ACT_KIND.SLACK_MEMBER_TOKEN_CONNECT]: (input, options) =>
        press(options, (pressed) => memberSlack(input, pressed)),
      [WORKSPACE_ACT_KIND.WORKSPACE_BILLING_SETUP]: (input, options) =>
        press(options, (pressed) => billingSetup(input, pressed)),
      [WORKSPACE_ACT_KIND.WORKSPACE_BILLING_PORTAL]: (input, options) =>
        press(options, (pressed) => billingPortal(input, pressed)),
      [INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_ADD]: (input, options) =>
        input.auth === CUSTOM_MCP_AUTH.OAUTH
          ? press(options, (pressed) => customMcpAdd(input, pressed))
          : customMcpAdd(input, options),
      [INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_UPDATE]: (input, options) =>
        "auth" in input && input.auth === CUSTOM_MCP_AUTH.OAUTH
          ? press(options, (pressed) => customMcpUpdate(input, pressed))
          : customMcpUpdate(input, options),
      [INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_SIGN_IN]: (input, options) =>
        press(options, (pressed) => customMcpSignIn(input, pressed)),
    };
  };

  const open = (url: string, press?: string): void => {
    if (!isWebAddress(url)) {
      console.warn("An address that is not an http or https one was not opened.");

      return;
    }

    const tab = press === undefined ? undefined : waiting.get(press);

    if (press === undefined || tab === undefined) {
      browser.openLink(url);

      return;
    }

    waiting.delete(press);

    if (tab === null) {
      browser.leave(() => {
        rememberReturn(browser.address());
        browser.navigate(url);
      });

      return;
    }

    if (tab.closed) return;
    tab.location.replace(url);
    dropAbandoned();
    handedOff.set(press, Date.now());
  };

  const claim = (handoff: string): boolean => {
    dropAbandoned();

    return handedOff.delete(handoff);
  };

  const listen = (): (() => void) => {
    forgetReturn();

    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) forgetReturn();
    };

    window.addEventListener("pageshow", restored);
    const channel = new BroadcastChannel(CONNECT_CHANNEL);
    channel.onmessage = (event) => {
      const landed = saying(event, CONNECT_SAID.LANDED);

      if (landed?.handoff === undefined || !claim(landed.handoff)) return;
      channel.postMessage({ kind: CONNECT_SAID.MINE, landing: landed.landing });
      window.focus();
    };

    return () => {
      channel.close();
      window.removeEventListener("pageshow", restored);
    };
  };

  return { portClient, open, listen };
}

export function tabBrowser(
  openLink: (url: string) => void,
  leave: (go: () => void) => void,
  history: RouterHistory,
): ConnectBrowser {
  return {
    openEmptyTab: () => {
      const tab = window.open("", "_blank");

      if (tab !== null) tab.opener = null;

      return tab;
    },
    navigate: (url) => location.assign(url),
    leave,
    address: () => history.location.href,
    openLink,
  };
}
