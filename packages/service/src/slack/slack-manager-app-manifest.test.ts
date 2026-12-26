import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { describe, expect, it } from "vitest";
import { slackManagerAppManifest, slackManagerTitle } from "./slack-manager-app-manifest.js";

const AGENT_ID = "6f1c2a7e-0b9d-4e53-8a51-2f0d3c9b7e11";
const ORIGIN = "https://vespin.example";
const PAGE_LINK = `https://vespin.dev/acme/agent/${AGENT_ID}`;

describe("slackManagerAppManifest", () => {
  it("writes a Manager's app with its own name, scopes, events, and per-agent URLs", () => {
    expect(
      slackManagerAppManifest({
        agentId: AGENT_ID,
        title: "Charles",
        handle: null,
        memberNames: ["Charles Pan"],
        creatorName: "Charles Pan",
        pageLink: PAGE_LINK,
        origin: ORIGIN,
      }),
    ).toEqual({
      display_information: {
        name: "Charles (Vespin)",
        description: `Vespin Manager created by Charles Pan. ${PAGE_LINK}`,
      },
      features: {
        bot_user: { display_name: "Charles (Vespin)", always_online: true },
        agent_view: { agent_description: `Vespin Manager created by Charles Pan. ${PAGE_LINK}` },
        app_home: {
          home_tab_enabled: false,
          messages_tab_enabled: true,
          messages_tab_read_only_enabled: false,
        },
      },
      oauth_config: {
        redirect_urls: [`${ORIGIN}/api/slack/managers/${AGENT_ID}/oauth`],
        scopes: {
          bot: [
            "app_mentions:read",
            "assistant:write",
            "channels:history",
            "channels:join",
            "channels:read",
            "chat:write",
            "chat:write.customize",
            "files:read",
            "files:write",
            "groups:history",
            "groups:read",
            "im:history",
            "im:write",
            "reactions:read",
            "reactions:write",
            "usergroups:read",
            "users:read",
            "users:read.email",
          ],
        },
      },
      settings: {
        event_subscriptions: {
          request_url: `${ORIGIN}/api/slack/managers/${AGENT_ID}/events`,
          bot_events: [
            "app_mention",
            "message.im",
            "message.channels",
            "message.groups",
            "reaction_added",
            "reaction_removed",
            "app_uninstalled",
            "tokens_revoked",
          ],
        },
        interactivity: {
          is_enabled: true,
          request_url: `${ORIGIN}/api/slack/managers/${AGENT_ID}/interactivity`,
        },
        org_deploy_enabled: false,
      },
    });
  });

  it("cuts a long title to Slack's 35-character app name", () => {
    const manifest = slackManagerAppManifest({
      agentId: AGENT_ID,
      title: "Quarterly release coordination and triage manager",
      handle: null,
      memberNames: [],
      creatorName: undefined,
      pageLink: PAGE_LINK,
      origin: ORIGIN,
    });

    expect(manifest.display_information.name).toBe("Quarterly release coordination and");
  });

  it("keeps the description within Slack's 140 characters by linking to Vespin where the Manager's page does not fit, and names no creator who left", () => {
    const described = (creatorName: string | undefined, pageLink: string) =>
      slackManagerAppManifest({
        agentId: AGENT_ID,
        title: "Releases",
        handle: null,
        memberNames: [],
        creatorName,
        pageLink,
        origin: ORIGIN,
      }).display_information.description;

    const longLink = `https://vespin.dev/${"w".repeat(48)}/agent/${AGENT_ID}`;
    const cut = described("N".repeat(200), PAGE_LINK);

    expect([described("Charles Pan", longLink), described(undefined, PAGE_LINK)]).toEqual([
      "Vespin Manager created by Charles Pan. https://vespin.dev",
      `Vespin Manager. ${PAGE_LINK}`,
    ]);
    expect(cut).toHaveLength(140);
    expect(cut).toMatch(/N\. https:\/\/vespin\.dev$/u);
  });

  it("names the app and its bot user by the handle the member picked, whatever the title", () => {
    const manifest = slackManagerAppManifest({
      agentId: AGENT_ID,
      title: "Growth & Customers",
      handle: "Growth and Customers",
      memberNames: [],
      creatorName: undefined,
      pageLink: PAGE_LINK,
      origin: ORIGIN,
    });

    expect([manifest.display_information.name, manifest.features.bot_user.display_name]).toEqual([
      "Growth and Customers",
      "Growth and Customers",
    ]);
  });
});

describe("slackManagerTitle", () => {
  it("names each member's Chief of Staff after its member, by full name where first names repeat, so two never share a Slack name, and keeps the title of a renamed Chief of Staff or a shared Manager", () => {
    const members = [
      { userId: "dean", name: "Dean Stratakos" },
      { userId: "charles", name: "Charles Pan" },
      { userId: "alex-k", name: "Alex Kim" },
      { userId: "alex-r", name: "Alex Rivera" },
    ];

    const chief = { title: "Chief of Staff", managerRole: MANAGER_ROLE.CHIEF_OF_STAFF };

    expect(
      [
        { ...chief, userId: "dean" },
        { ...chief, userId: "charles" },
        { ...chief, userId: "alex-k" },
        { ...chief, userId: "alex-r" },
        { ...chief, title: null, userId: "dean" },
        { ...chief, title: "Friday", userId: "dean" },
        { title: "Release manager", managerRole: null, userId: "dean" },
      ].map((manager) => slackManagerTitle(manager, members)),
    ).toEqual([
      "Dean's Chief of Staff",
      "Charles's Chief of Staff",
      "Alex Kim's Chief of Staff",
      "Alex Rivera's Chief of Staff",
      "Dean's Chief of Staff",
      "Friday",
      "Release manager",
    ]);
  });
});
