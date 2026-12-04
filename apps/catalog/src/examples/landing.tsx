import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  BUTTON_VARIANT,
  Button,
  LANDING_SCENE,
  LandingBackedBy,
  LandingDualStage,
  LandingFacts,
  LandingKeySpecs,
  LandingLoopStrip,
  LandingMore,
  LandingPage,
  LandingRuntimeBand,
  LandingSection,
  LandingTitleDot,
  LostPage,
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
      specs={["Claude Code · Codex", "macOS · Web · iOS", "Apache-2.0"]}
      title={
        <>
          Plan tasks. Run agents.
          <br />
          Merge pull requests
          <LandingTitleDot />
        </>
      }
      lead="Designed to keep every task moving, day and night."
      actions={<Button variant={BUTTON_VARIANT.PRIMARY}>Download for Mac</Button>}
      footnote="Free & Apache-2.0"
      close={{
        kicker: "Open source",
        title: "Free and open source.",
        lead: "The app and the service behind it are one repository.",
        actions: <Button variant={BUTTON_VARIANT.OUTLINE}>View on GitHub</Button>,
        command: {
          label: "Add a Mac or Linux host",
          value: "curl -fsSL https://vespin.dev/install.sh | sh",
        },
      }}
      footer={<Foot />}
    >
      <LandingLoopStrip
        steps={[
          { number: "01", title: "Plan", detail: "Write the description and split sub-tasks." },
          { number: "02", title: "Run", detail: "Start Claude Code or Codex in the cloud." },
          { number: "03", title: "Coordinate", detail: "Answer decisions in one Inbox." },
          { number: "04", title: "Merge", detail: "Review diffs and merge pull requests." },
        ]}
      />
      <LandingSection
        index="01 / Inbox"
        title="Monitor all your agents with one inbox."
        lead="Agents only post to your inbox when something needs your attention."
        aside={
          <LandingKeySpecs
            items={[
              { tag: "Decide", detail: "Pick an option by number.", keys: ["1", "2"] },
              { tag: "Triage", detail: "Resolve or snooze.", keys: ["E", "H"] },
            ]}
          />
        }
        scene={LANDING_SCENE.INBOX}
      />
      <LandingDualStage
        index="02 / Coordination"
        title="Agents coordinate. Teams jump in."
        lead={`Start agents from the app, @${PRODUCT_NAME} in Slack, or the CLI.`}
        primary={{
          label: "Agent handoff",
          tag: "Live transcript",
          scene: LANDING_SCENE.AGENTS,
        }}
        secondary={{
          label: "Slack & CLI",
          tag: "Dispatch",
          scene: LANDING_SCENE.STARTS,
        }}
      />
      <LandingRuntimeBand
        index="03 / Runtime"
        title="Your plans. Your machines."
        lead="Run agents on your Codex or Claude plan, or bring your own API keys."
        chamberLabel="Mac & mobile"
        providers={[
          {
            title: "A model per agent",
            detail: "Agents in one task can each run on a different model and effort.",
          },
        ]}
        connectMore={{ label: "Connect an agent", href: "#connect" }}
        targets={[
          { label: "Cloud", detail: "Isolated sandboxes with Chromium and automations." },
          { label: "Machine", detail: "Runs on your Mac or Linux host." },
        ]}
        appsMore={{ label: "Get the apps", href: "#apps" }}
      />
      <LandingSection
        title="Bring your own subscriptions and keys."
        lead="Run agents on your Codex or Claude plan, or bring your own API keys."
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
                detail: "Anthropic or OpenAI bills your plan or key for model calls.",
              },
            ]}
          />
        }
      />
      <LandingMore
        index="04 / Capabilities"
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
