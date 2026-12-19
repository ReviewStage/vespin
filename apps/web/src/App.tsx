import { REPOSITORY_URL } from "@repo/features/desktop-download";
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
import {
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
      title="The unified workspace for you and your agents"
      lead="Built to keep you and your agents on the same page across every task."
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
    >
      <LandingSection
        title="Your very own Chief of Staff"
        lead="Your go-to for all your work. Ask for a feature or a fix, and it hands the work to the right agents and tracks it to done."
        scene={LANDING_SCENE.CHIEF}
      />
      <LandingSection
        title="Create your own engineering team"
        lead="Spin up a persistent Manager in one click. Each owns part of your codebase and learns how you work."
        scene={LANDING_SCENE.MANAGERS}
      />
      <LandingSection
        title="Monitor your agents with one inbox"
        lead="Agents post here only when they need you, with just the context to decide and a clean way to respond."
        scene={LANDING_SCENE.INBOX}
      />
      <LandingSection
        title="Stay in the loop from anywhere"
        lead={`Mention @${PRODUCT_NAME} in Slack, run the vespin CLI, or reply from your phone.`}
        scene={LANDING_SCENE.STARTS}
      />
      <LandingSection
        title="Bring your own subscriptions and keys"
        lead="Run agents on your Claude, Codex, Gemini, or Cursor plan, or bring your own API keys."
        scene={LANDING_SCENE.KEYS}
      />
      <LandingSection
        title="Check in from anywhere"
        lead={`Use ${PRODUCT_NAME} on the web, on your Mac, or on our iPhone app (coming soon).`}
        scene={LANDING_SCENE.DEVICES}
      />
      <LandingMore title="And much more." items={MORE_FEATURES} />
    </LandingPage>
  );
}
