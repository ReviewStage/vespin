import { ENTITY_KIND } from "@repo/features/entity-kind";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { EntityGlyph } from "@repo/panel/entities/entity-glyph";
import {
  BUTTON_VARIANT,
  ButtonLink,
  ComputerUseIcon,
  LANDING_SCENE,
  LANDING_SECTION_GROUND,
  LANDING_SECTION_LAYOUT,
  LANDING_SHOT,
  LANDING_SHOT_GROUND,
  LandingBackedBy,
  LandingMore,
  type LandingMoreItem,
  LandingPage,
  LandingSection,
  type LandingShotSource,
  MARK_PROVIDER,
  ProviderMark,
  TerminalIcon,
  WaveformIcon,
} from "@repo/ui";
import { KanbanIcon, ServerIcon, TargetIcon } from "@repo/ui/icons";
import { GUIDES_PATH } from "./guides";
import {
  DOCS_URL,
  REPOSITORY_URL,
  SITE_PAGE,
  SiteBarDownload,
  SiteDownload,
  SiteFooterLinks,
  SiteNavigation,
  WEB_APP_URL,
} from "./SiteChrome";

const LANDING_CAST = {
  member: { name: "Charles Pan", picture: "/assets/charles-pan.jpeg" },
  teammate: { name: "Dean Stratakos", picture: "/assets/dean-stratakos.jpeg" },
};

/**
 * The app's own screens and a clip of it in Slack, each shot from the web
 * app's fixture data (an invented workspace), served from `public/landing/`.
 */
const SHOT = {
  CHIEF_OF_STAFF: {
    kind: LANDING_SHOT.PICTURE,
    src: "/landing/chief-of-staff.webp",
    width: 2880,
    height: 1800,
    label:
      "The app open on the Chief of Staff, who hands an export bug and the SSO work to two Managers and says the fix's pull request is ready",
  },
  INBOX: {
    kind: LANDING_SHOT.PICTURE,
    src: "/landing/inbox.webp",
    width: 2216,
    height: 1426,
    label: "The Inbox, open on an agent's question with three answers to pick from",
  },
  MANAGER: {
    kind: LANDING_SHOT.PICTURE,
    src: "/landing/manager.webp",
    width: 2216,
    height: 1426,
    label:
      "A Release manager's chat: its agent's pull request is open and passing, and it waits on a teammate's review",
  },
  PULL_REQUEST: {
    kind: LANDING_SHOT.PICTURE,
    src: "/landing/pull-request.webp",
    width: 2200,
    height: 1690,
    label: "A task in the Mac app: its agent's conversation beside the pull request it opened",
  },
  PHONE_INBOX: {
    kind: LANDING_SHOT.PICTURE,
    src: "/landing/phone-inbox.webp",
    width: 786,
    height: 1610,
    label: "The Inbox in the web app on a phone",
  },
  SLACK: {
    kind: LANDING_SHOT.VIDEO,
    src: "/landing/slack.mp4",
    poster: "/landing/slack-poster.webp",
    width: 1276,
    height: 956,
    ground: LANDING_SHOT_GROUND.LIGHT,
    label: `A Slack thread where a teammate mentions @${PRODUCT_NAME}, which fixes the bug and posts the pull request`,
  },
} as const satisfies Record<string, LandingShotSource>;

const MORE_FEATURES: readonly LandingMoreItem[] = [
  {
    id: "computer",
    icon: <ComputerUseIcon />,
    title: "Computer use",
    words: "Agents can see and use the Mac apps you allow.",
  },
  {
    id: "goal",
    icon: <TargetIcon />,
    title: "Goal mode",
    words: "Set a goal with /goal and the agent keeps going until it's met.",
  },
  {
    id: "voice",
    icon: <WaveformIcon />,
    title: "Voice mode",
    words: "Call an agent and talk a task through out loud.",
  },
  {
    id: "mcp",
    icon: <TerminalIcon />,
    title: "MCP and CLI",
    words: `Drive ${PRODUCT_NAME} from your favorite harness.`,
  },
  {
    id: "host",
    icon: <ServerIcon />,
    title: "Bring your own host",
    words: "Run agents on your own Macs and Linux machines, or in our cloud.",
  },
  {
    id: "tasks",
    icon: <KanbanIcon />,
    title: "Task management",
    words: "Tasks with descriptions, sub-tasks, and statuses your agents keep current.",
  },
  {
    id: "slack",
    icon: <ProviderMark provider={MARK_PROVIDER.SLACK} />,
    title: "Slack",
    words: `Mention @${PRODUCT_NAME} to start an agent, and trade messages and files with it in the thread.`,
  },
  {
    id: "automations",
    icon: <EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />,
    title: "Automations",
    words: "Start agents on a schedule, on GitHub and Sentry events, or from a webhook.",
  },
];

const Y_COMBINATOR_PAGE = "https://www.ycombinator.com/companies/vespin";

export function App(): React.JSX.Element {
  return (
    <LandingPage
      bar={<SiteNavigation current={{ page: SITE_PAGE.HOME }} />}
      barCall={<SiteBarDownload />}
      badge={<LandingBackedBy href={Y_COMBINATOR_PAGE} />}
      title={
        <>
          The unified workspace for <em>teams and agents.</em>
        </>
      }
      lead="Designed to keep every task moving, day and night."
      actions={
        <>
          <SiteDownload />
          <ButtonLink variant={BUTTON_VARIANT.OUTLINE} href={WEB_APP_URL}>
            Continue on web
          </ButtonLink>
        </>
      }
      close={{
        title: `Try ${PRODUCT_NAME} today.`,
        actions: (
          <>
            <SiteDownload />
            <ButtonLink
              variant={BUTTON_VARIANT.OUTLINE}
              href={REPOSITORY_URL}
              icon={<ProviderMark provider={MARK_PROVIDER.GITHUB} />}
            >
              GitHub
            </ButtonLink>
          </>
        ),
      }}
      footer={<SiteFooterLinks current={{ page: SITE_PAGE.HOME }} />}
      cast={LANDING_CAST}
      heroShot={SHOT.CHIEF_OF_STAFF}
    >
      <LandingSection
        title="Monitor all your agents with one inbox."
        lead="Agents only post to your inbox when something needs your attention."
        more={{ label: "Learn more", href: `${GUIDES_PATH}/how-the-vespin-inbox-works` }}
        layout={LANDING_SECTION_LAYOUT.WIDE}
        stage={{ shot: SHOT.INBOX }}
      />
      <LandingSection
        title="Your team and agents, in one place."
        lead="Agents hand off work and message each other, and anyone on your team can jump in with an @mention."
        layout={LANDING_SECTION_LAYOUT.WIDE}
        ground={LANDING_SECTION_GROUND.NIGHT}
        stage={{ shot: SHOT.MANAGER }}
      />
      <LandingSection
        title="Bring your own subscriptions and keys."
        lead="Run agents on your Codex or Claude plan, or bring your own API keys."
        more={{ label: "Connect an agent", href: `${DOCS_URL}/install#connect-an-agent` }}
        stage={{ scene: LANDING_SCENE.KEYS }}
      />
      <LandingSection
        title="Check in from anywhere."
        lead="Use the Mac app at your desk, or the web app on your phone."
        more={{ label: "Get the apps", href: `${DOCS_URL}/install#download-for-mac` }}
        stage={{ shot: SHOT.PULL_REQUEST, phone: SHOT.PHONE_INBOX }}
      />
      <LandingSection
        title="Start agents from Slack or your terminal."
        lead={`Mention @${PRODUCT_NAME} in a thread, or run the vespin CLI.`}
        stage={{ shot: SHOT.SLACK, terminal: true }}
      />
      <LandingMore title="And much more." items={MORE_FEATURES} />
    </LandingPage>
  );
}
