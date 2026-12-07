import { ENTITY_KIND } from "@repo/features/entity-kind";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { EntityGlyph } from "@repo/panel/entities/entity-glyph";
import {
  BUTTON_VARIANT,
  ButtonLink,
  ComputerUseIcon,
  LANDING_SCENE,
  LandingBackedBy,
  LandingMore,
  type LandingMoreItem,
  LandingPage,
  LandingSection,
  MARK_PROVIDER,
  ProviderMark,
  TerminalIcon,
  WaveformIcon,
} from "@repo/ui";
import { KanbanIcon, LightbulbIcon, ServerIcon, TargetIcon } from "@repo/ui/icons";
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
    id: "memory",
    icon: <LightbulbIcon />,
    title: "Memory",
    words:
      "Decide once. Your agents keep your workspace's facts and conventions for every later task.",
  },
  {
    id: "automations",
    icon: <EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />,
    title: "Automations",
    words:
      "Start agents, or message a Manager, on a schedule, on GitHub and Sentry events, or from a webhook.",
  },
];

const Y_COMBINATOR_PAGE = "https://www.ycombinator.com/companies/vespin";

export function App(): React.JSX.Element {
  return (
    <LandingPage
      bar={<SiteNavigation current={{ page: SITE_PAGE.HOME }} />}
      barCall={<SiteBarDownload />}
      badge={<LandingBackedBy href={Y_COMBINATOR_PAGE} />}
      title="Put an engineering team on your roadmap."
      lead="Tell your Chief of Staff what's next. It hands each piece to a Manager, who runs Claude Code and Codex agents on it day and night and brings you pull requests to merge."
      actions={
        <>
          <SiteDownload />
          <ButtonLink variant={BUTTON_VARIANT.OUTLINE} href={WEB_APP_URL}>
            Continue on web
          </ButtonLink>
        </>
      }
      close={{
        title: "Wake up to pull requests.",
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
    >
      <LandingSection
        title="Start with your Chief of Staff."
        lead="Every member gets one, and only you see yours. Press ⌘N and say what you want: it sets up your Managers, hands them the work, and checks in on how it's going."
        more={{ label: "Learn more", href: `${DOCS_URL}/managers#chief-of-staff` }}
        scene={LANDING_SCENE.CHIEF}
      />
      <LandingSection
        title="Give every area a Manager."
        lead="Start from a Backend, Frontend, QA, or Security template, or write your own. Each Manager keeps its own instructions and memories, and stays on the job until you archive it."
        scene={LANDING_SCENE.MANAGERS}
      />
      <LandingSection
        title="They run the agents. You make the calls."
        lead="A Manager's agents report to it, not to you. Your Inbox only hears about the decisions that are yours."
        more={{ label: "Learn more", href: `${GUIDES_PATH}/how-the-vespin-inbox-works` }}
        scene={LANDING_SCENE.INBOX}
      />
      <LandingSection
        title="Talk to your team from Slack."
        lead="Your Chief of Staff and Managers post in Slack under their own name and face, and your reply in their thread reaches them. The vespin CLI works from your terminal."
        scene={LANDING_SCENE.STARTS}
      />
      <LandingSection
        title="Bring your own subscriptions and keys."
        lead="Run agents on your Codex or Claude plan, or bring your own API keys."
        more={{ label: "Connect an agent", href: `${DOCS_URL}/install#connect-an-agent` }}
        scene={LANDING_SCENE.KEYS}
      />
      <LandingSection
        title="Check in from anywhere."
        lead="Use the Mac app at your desk, or the web app on your phone."
        more={{ label: "Get the apps", href: `${DOCS_URL}/install#download-for-mac` }}
        scene={LANDING_SCENE.DEVICES}
      />
      <LandingMore title="And much more." items={MORE_FEATURES} />
    </LandingPage>
  );
}
