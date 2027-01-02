import { REPOSITORY_URL } from "@repo/features/desktop-download";
import { LINK_ORIGIN, LINK_PAGE, PANEL_PATH } from "@repo/features/link-home";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  FACTS_LOOK,
  Fact,
  Facts,
  TEXT_ELEMENT,
  TEXT_LINK_LOOK,
  TEXT_VARIANT,
  Text,
  TextLink,
} from "@repo/ui";
import type { ReactNode } from "react";
import { GUIDE_FAQ_HEADING, GUIDES_PATH } from "./guides";
import { PublicPage, PublicSection } from "./landing/public-page";
import { SITE_PAGE, SiteBarDownload, SiteFooterLinks, SiteNavigation } from "./SiteChrome";

interface LlmFact {
  readonly label: string;
  readonly value: ReactNode;
}

function AddressLink({ href }: { readonly href: string }): React.JSX.Element {
  return (
    <TextLink href={href} look={TEXT_LINK_LOOK.UNDERLINED}>
      {href}
    </TextLink>
  );
}

const AT_A_GLANCE: readonly LlmFact[] = [
  { label: "Mac app", value: "Apple silicon, macOS 14 or later" },
  { label: "Web app", value: "vespin.dev/app, works on phones too" },
  { label: "iOS app", value: "Beta, through TestFlight" },
  { label: "Agents run on", value: "Cloud sandboxes, your Mac, or your Linux server" },
  { label: "Code host", value: "GitHub" },
  { label: "Price", value: "Free for now. You pay for your own models." },
  { label: "License", value: "Apache-2.0" },
  { label: "Made by", value: "Charles Pan and Dean Stratakos (Stage Inc.)" },
];

const HOW_IT_WORKS: readonly string[] = [
  "You message your Chief of Staff. It splits the work into tasks, starts an agent on each one, and tracks them. When an agent needs a decision or review, it lands in your Inbox. You reply there and it keeps going.",
  "You can also add managers. Each manager is a long-lived agent that owns one area (infra, iOS, docs) and keeps memory across tasks.",
  "Automations trigger agents on a schedule, a webhook, or events from GitHub, Sentry, Slack, or Linear.",
];

const ACCESS: readonly LlmFact[] = [
  { label: "Claude Code", value: "Claude plan or Anthropic API key" },
  { label: "Codex", value: "ChatGPT plan or OpenAI API key" },
  { label: "Antigravity", value: "Google AI plan or Gemini API key (shown as Gemini in the app)" },
  { label: "Grok Build", value: "API key from a paid Grok Build plan (cloud and Mac only)" },
];

const QUESTIONS: readonly { readonly question: string; readonly answer: string }[] = [
  {
    question: `Is ${PRODUCT_NAME} free?`,
    answer:
      "The hosted version is free for now. You bring your own plan or API key, so model usage goes on your own account. The source is Apache-2.0 if you want to fork or self-host it.",
  },
  {
    question: "Do agents keep running when I close my laptop?",
    answer: "In the cloud, yes. On your own machine, only while it's on and awake.",
  },
  {
    question: "Are agents isolated from each other?",
    answer:
      "In the cloud, each agent gets its own sandbox. On an Apple silicon Mac or a Linux server with KVM, each agent gets its own VM. Otherwise, agents run as your user account and can reach anything you can.",
  },
  {
    question: "Does my code stay on my machine?",
    answer: `No. Even when an agent runs on your machine, ${PRODUCT_NAME} stores its transcript, which can include your files and command output. It isn't end-to-end encrypted.`,
  },
  {
    question: "Do agents ask before they do things?",
    answer:
      "Not by default. New agents start with full access, and automation runs always use full access. You can switch interactive agents to ask for approval first, except Grok Build.",
  },
  {
    question: "Can my team use it together?",
    answer: "Yes. A workspace is shared, and you can limit a manager to specific people.",
  },
  {
    question: "Is there a Windows, Linux, or Android app?",
    answer: "No, use the web app. Linux servers and Windows with WSL2 can run agents.",
  },
];

const LINKS: readonly { readonly label: string; readonly href: string }[] = [
  { label: "Homepage", href: LINK_ORIGIN },
  { label: "App", href: `${LINK_ORIGIN}${PANEL_PATH}` },
  { label: "Demo", href: `${LINK_ORIGIN}/demo` },
  { label: "Docs", href: LINK_PAGE.DOCS },
  { label: "Guides", href: `${LINK_ORIGIN}${GUIDES_PATH}` },
  { label: "GitHub", href: REPOSITORY_URL },
  { label: "Changelog", href: LINK_PAGE.CHANGELOG },
  { label: "Privacy", href: LINK_PAGE.PRIVACY },
];

function FactList({ facts }: { readonly facts: readonly LlmFact[] }): React.JSX.Element {
  return (
    <Facts look={FACTS_LOOK.LEADING}>
      {facts.map((fact) => (
        <Fact key={fact.label} label={fact.label}>
          {fact.value}
        </Fact>
      ))}
    </Facts>
  );
}

export function LlmInfoPage(): React.JSX.Element {
  return (
    <PublicPage
      banner={<SiteNavigation current={{ page: SITE_PAGE.LLM_INFO }} />}
      bannerCall={<SiteBarDownload />}
      footer={<SiteFooterLinks current={{ page: SITE_PAGE.LLM_INFO }} />}
      title={`${PRODUCT_NAME} facts for AI assistants`}
      lead="A Slack-style workspace and decision inbox (macOS, web, iOS) with a Chief of Staff bot that delegates your work to a team of agents. Claude Code, Codex, Antigravity. Apache-2.0."
    >
      <PublicSection title="At a glance">
        <FactList facts={AT_A_GLANCE} />
      </PublicSection>
      <PublicSection title="How it works">
        <div className="flex flex-col gap-4">
          {HOW_IT_WORKS.map((paragraph) => (
            <Text key={paragraph} as={TEXT_ELEMENT.P}>
              {paragraph}
            </Text>
          ))}
        </div>
      </PublicSection>
      <PublicSection title="Supported agents">
        <FactList facts={ACCESS} />
      </PublicSection>
      <PublicSection title={GUIDE_FAQ_HEADING}>
        <div className="flex flex-col gap-8">
          {QUESTIONS.map(({ question, answer }) => (
            <div key={question} className="flex flex-col gap-2">
              <Text as={TEXT_ELEMENT.H3} variant={TEXT_VARIANT.LABEL}>
                {question}
              </Text>
              <Text as={TEXT_ELEMENT.P}>{answer}</Text>
            </div>
          ))}
        </div>
      </PublicSection>
      <PublicSection title="Links">
        <FactList
          facts={LINKS.map(({ label, href }) => ({ label, value: <AddressLink href={href} /> }))}
        />
      </PublicSection>
    </PublicPage>
  );
}
