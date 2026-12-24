import { INTEGRATION_NAME } from "@repo/features/integration-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  BUTTON_VARIANT,
  Button,
  LANDING_SCENE,
  LandingBackedBy,
  LandingFacts,
  LandingMore,
  LandingPage,
  LandingSection,
  LogoMarquee,
  LostPage,
  MARK_PROVIDER,
  ProviderMark,
  ScrollArea,
  SiteBarPages,
  SiteFootLinks,
  TerminalIcon,
  WaveformIcon,
} from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function Bar(): React.JSX.Element {
  return (
    <nav className="catalog-public-banner" aria-label="Site">
      <span className="catalog-public-wordmark">{PRODUCT_NAME}</span>
      <span className="catalog-public-links">
        <SiteBarPages>
          <span>About</span>
          <span>Changelog</span>
        </SiteBarPages>
        <span>Sign in</span>
      </span>
    </nav>
  );
}

function Foot(): React.JSX.Element {
  return (
    <SiteFootLinks
      facts={["Apache-2.0", "macOS 14+"]}
      links={[
        { label: "About", href: "#landing-foot-about" },
        { label: "Docs", href: "#landing-foot-docs" },
        { label: "Changelog", href: "#landing-foot-changelog" },
        { label: "RSS", href: "#landing-foot-rss" },
        { label: "Privacy", href: "#landing-foot-privacy" },
        { label: "Contact", href: "#landing-foot-contact" },
      ]}
      notice="© 2026 Acme Inc."
    />
  );
}

function Landing(): React.JSX.Element {
  return (
    <LandingPage
      bar={<Bar />}
      badge={<LandingBackedBy href="https://www.ycombinator.com/companies" />}
      title="The unified workspace for teams and agents."
      lead="Designed to keep every task moving, day and night."
      actions={<Button variant={BUTTON_VARIANT.PRIMARY}>Download for Mac</Button>}
      close={{
        title: "Free and open source.",
        lead: "The app and the service behind it are one repository.",
        actions: <Button variant={BUTTON_VARIANT.OUTLINE}>View on GitHub</Button>,
      }}
      footer={<Foot />}
    >
      <div className="py-16">
        <p className="mb-6 text-center text-label text-soft-foreground">Works with</p>
        <LogoMarquee
          label="Works with"
          labels="beside"
          logos={[
            MARK_PROVIDER.GITHUB,
            MARK_PROVIDER.LINEAR,
            MARK_PROVIDER.SLACK,
            MARK_PROVIDER.NOTION,
            MARK_PROVIDER.SENTRY,
            MARK_PROVIDER.VERCEL,
            MARK_PROVIDER.NEON,
            MARK_PROVIDER.SUPABASE,
            MARK_PROVIDER.GRANOLA,
            MARK_PROVIDER.RESEND,
            MARK_PROVIDER.MERCURY,
          ].map((provider) => ({
            svg: <ProviderMark provider={provider} />,
            name: INTEGRATION_NAME[provider],
          }))}
        />
      </div>
      <LandingSection
        title="Chief of Staff"
        lead="One chat for all your work."
        scene={LANDING_SCENE.CHIEF}
      />
      <LandingSection
        title="Monitor all your agents with one inbox."
        lead="Agents only post to your inbox when something needs your attention."
        scene={LANDING_SCENE.INBOX}
      />
      <LandingSection
        title="Bring your own subscriptions and keys."
        lead="Run agents on your Claude, Codex, or Google AI plan, or bring your own API keys."
        scene={LANDING_SCENE.KEYS}
        aside={
          <LandingFacts
            facts={[
              {
                title: "A model per agent",
                detail: "Agents in one task can each run on a different model and effort.",
              },
              {
                title: `Nothing billed by ${PRODUCT_NAME}`,
                detail: "Anthropic, OpenAI, or Google bills your plan or key for model calls.",
              },
            ]}
          />
        }
      />
      <LandingSection
        title="Start agents from Slack or your terminal."
        lead={`Mention @${PRODUCT_NAME} in a thread, or run the vespin CLI.`}
        scene={LANDING_SCENE.STARTS}
      />
      <LandingMore
        title="And much more."
        items={[
          {
            id: "voice",
            icon: <WaveformIcon />,
            title: "Voice mode",
            words: "Call an agent and talk a task through out loud.",
          },
          {
            id: "cli",
            icon: <TerminalIcon />,
            title: "MCP and CLI",
            words: "Work from Claude Code, Codex, Cursor, or your terminal.",
          },
        ]}
      />
    </LandingPage>
  );
}

function Lost(): React.JSX.Element {
  return (
    <LostPage
      bar={<Bar />}
      footer={<Foot />}
      address="/docs/getting-startd"
      title="No agent could find this page."
      lead="The link may be mistyped, or the page may have moved."
      actions={<Button variant={BUTTON_VARIANT.PRIMARY}>Back to home</Button>}
    />
  );
}

function LandingExample(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="landing-page" title="The landing, its features, and its close">
        <div className="catalog-screen catalog-screen-public">
          <ScrollArea>
            <Landing />
          </ScrollArea>
        </div>
      </CatalogSection>
      <CatalogSection id="lost-page" title="The page an unknown address is answered with">
        <div className="catalog-screen catalog-screen-public">
          <ScrollArea>
            <Lost />
          </ScrollArea>
        </div>
      </CatalogSection>
    </>
  );
}

export const LANDING_EXAMPLE: Example = {
  id: "landing",
  title: "Landing",
  Render: LandingExample,
};
