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
    words: "Agents remember your conventions, like how you name branches or write migrations.",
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
      title="Your own engineering team, at your command."
      lead="Hand off features, bug fixes, and flaky tests. Get back pull requests ready to merge."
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
        title="Tell your Chief of Staff what's next."
        lead="It splits the work across your Managers and reports back with pull requests."
        more={{ label: "Learn more", href: `${DOCS_URL}/managers#chief-of-staff` }}
        scene={LANDING_SCENE.CHIEF}
      />
      <LandingSection
        title="Put a Manager on backend, releases, or design."
        lead="Each one runs its own agents, learns your conventions, and only pings you when it needs a decision."
        scene={LANDING_SCENE.MANAGERS}
      />
      <LandingSection
        title="They do the work. You make the calls."
        lead="Your Inbox only holds what needs you: a migration to approve, a design to pick."
        more={{ label: "Learn more", href: `${GUIDES_PATH}/how-the-vespin-inbox-works` }}
        scene={LANDING_SCENE.INBOX}
      />
      <LandingSection
        title="Work with them from Slack or your terminal."
        lead="Managers post progress to your Slack channels. Reply in the thread, or run the vespin CLI."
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
