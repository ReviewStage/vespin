import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { type ReactNode, useId } from "react";
import { ICON_SIZE } from "../../icons/icons.js";
import { HarnessMark } from "../../marks/harness-mark.js";
import { MarkOrb } from "../../marks/mark-orb.js";
import { BUTTON_SIZE } from "../button/button.js";
import { CopyButton } from "../copy-button/copy-button.js";
import { GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { Shortcut } from "../shortcut/shortcut.js";
import { TEXT_LINK_HEIGHT, TextLink } from "../text-link/text-link.js";
import { type LandingCast, LandingCastProvider } from "./landing-desktop.js";
import { LANDING_FIELD, LandingField, type LandingFieldPattern } from "./landing-field.js";
import { LandingHeroApp } from "./landing-hero.js";
import { LANDING_SCENE, type LandingScene, LandingSceneView } from "./landing-scenes.js";
import { SiteFrame, SiteRule } from "./site-frame.js";

export type { LandingCast, LandingPerson } from "./landing-desktop.js";

export { SiteBarPages } from "./site-frame.js";

export { LANDING_SCENE, type LandingScene };

const SCENE_FIELD: Readonly<Record<LandingScene, LandingFieldPattern | null>> = {
  [LANDING_SCENE.INBOX]: LANDING_FIELD.FLOW,
  [LANDING_SCENE.AGENTS]: LANDING_FIELD.WAVES,
  [LANDING_SCENE.AUTOMATIONS]: LANDING_FIELD.RINGS,
  [LANDING_SCENE.DEVICES]: LANDING_FIELD.FLOW,
  [LANDING_SCENE.KEYS]: null,
  [LANDING_SCENE.STARTS]: LANDING_FIELD.RINGS,
};

function writeClipboard(text: string): Promise<void> {
  if (typeof navigator === "undefined" || navigator.clipboard === undefined)
    return Promise.reject(new Error("Clipboard unavailable"));

  return navigator.clipboard.writeText(text);
}

export function LandingTitleDot(): React.JSX.Element {
  return <span className="ui-landing-title-accent">.</span>;
}

function GridJoints(): React.JSX.Element {
  return (
    <span className="ui-landing-joints" aria-hidden="true">
      <i className="ui-landing-joint ui-landing-joint-start" />
      <i className="ui-landing-joint ui-landing-joint-end" />
    </span>
  );
}

function SectionKicker({ index }: { index?: string | undefined }): React.JSX.Element | null {
  if (index === undefined) return null;

  return <p className="ui-landing-kicker">{index}</p>;
}

export type LandingLoopStep = {
  readonly number: string;
  readonly title: string;
  readonly detail: string;
};

export function LandingLoopStrip({
  steps,
}: {
  steps: readonly LandingLoopStep[];
}): React.JSX.Element {
  return (
    <section className="ui-landing-band ui-landing-loop" aria-label={`How ${PRODUCT_NAME} works`}>
      <GridJoints />
      <ol className="ui-landing-loop-grid">
        {steps.map((step) => (
          <li key={step.number} className="ui-landing-loop-cell">
            <span className="ui-landing-loop-num">{step.number}</span>
            <h2 className="ui-landing-loop-title">{step.title}</h2>
            <p className="ui-landing-loop-detail">{step.detail}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

export type LandingKeySpec = {
  readonly tag: string;
  readonly detail: string;
  readonly keys?: readonly string[] | undefined;
};

export function LandingKeySpecs({
  items,
}: {
  items: readonly LandingKeySpec[];
}): React.JSX.Element {
  return (
    <dl className="ui-landing-keyspecs">
      {items.map((item) => (
        <div key={item.tag} className="ui-landing-keyspec-row">
          <dt className="ui-landing-keyspec-tag">{item.tag}</dt>
          <dd className="ui-landing-keyspec-detail">{item.detail}</dd>
          {item.keys === undefined || item.keys.length === 0 ? null : (
            <dd className="ui-landing-keyspec-keys">
              {item.keys.map((accelerator) => (
                <Shortcut key={accelerator} accelerator={accelerator} value />
              ))}
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}

export function LandingSection({
  index,
  title,
  lead,
  more,
  scene,
  aside,
  chamberLabel,
  chamberTag,
}: {
  index?: string | undefined;
  title: ReactNode;
  lead: ReactNode;
  more?: { readonly label: string; readonly href: string } | undefined;
  scene: LandingScene;
  aside?: ReactNode;
  chamberLabel?: string | undefined;
  chamberTag?: string | undefined;
}): React.JSX.Element {
  const titleId = `${useId()}title`;
  const field = SCENE_FIELD[scene];

  return (
    <section className="ui-landing-band ui-landing-section" aria-labelledby={titleId}>
      <GridJoints />
      <div className="ui-landing-section-body">
        <div className="ui-landing-section-words">
          <SectionKicker index={index} />
          <h2 className="ui-landing-section-title" id={titleId}>
            {title}
          </h2>
          <p className="ui-landing-lead">{lead}</p>
          {aside}
          {more === undefined ? null : (
            <span className="ui-landing-section-more">
              <TextLink href={more.href} height={TEXT_LINK_HEIGHT.CONTROL}>
                {more.label} →
              </TextLink>
            </span>
          )}
        </div>
        <div className="ui-landing-chamber" data-scene={scene}>
          {chamberLabel === undefined && chamberTag === undefined ? null : (
            <div className="ui-landing-chamber-bar">
              {chamberLabel === undefined ? null : (
                <span className="ui-landing-chamber-label">{chamberLabel}</span>
              )}
              {chamberTag === undefined ? null : (
                <span className="ui-landing-chamber-tag">{chamberTag}</span>
              )}
            </div>
          )}
          <div className="ui-landing-stage" data-scene={scene}>
            {field === null ? null : <LandingField pattern={field} />}
            <LandingSceneView scene={scene} />
          </div>
        </div>
      </div>
    </section>
  );
}

export type LandingChamber = {
  readonly label: string;
  readonly tag: string;
  readonly scene: LandingScene;
};

export function LandingDualStage({
  index,
  title,
  lead,
  primary,
  secondary,
}: {
  index: string;
  title: ReactNode;
  lead: ReactNode;
  primary: LandingChamber;
  secondary: LandingChamber;
}): React.JSX.Element {
  const titleId = `${useId()}title`;
  const primaryField = SCENE_FIELD[primary.scene];
  const secondaryField = SCENE_FIELD[secondary.scene];

  return (
    <section className="ui-landing-band ui-landing-dual" aria-labelledby={titleId}>
      <GridJoints />
      <div className="ui-landing-dual-head">
        <div className="ui-landing-dual-head-main">
          <SectionKicker index={index} />
          <h2 className="ui-landing-section-title" id={titleId}>
            {title}
          </h2>
        </div>
        <p className="ui-landing-lead">{lead}</p>
      </div>
      <div className="ui-landing-dual-grid">
        <div className="ui-landing-chamber ui-landing-dual-primary" data-scene={primary.scene}>
          <div className="ui-landing-chamber-bar">
            <span className="ui-landing-chamber-label">{primary.label}</span>
            <span className="ui-landing-chamber-tag">{primary.tag}</span>
          </div>
          <div className="ui-landing-stage" data-scene={primary.scene}>
            {primaryField === null ? null : <LandingField pattern={primaryField} />}
            <LandingSceneView scene={primary.scene} />
          </div>
        </div>
        <div className="ui-landing-chamber ui-landing-dual-secondary" data-scene={secondary.scene}>
          <div className="ui-landing-chamber-bar">
            <span className="ui-landing-chamber-label">{secondary.label}</span>
            <span className="ui-landing-chamber-tag">{secondary.tag}</span>
          </div>
          <div className="ui-landing-stage" data-scene={secondary.scene}>
            {secondaryField === null ? null : <LandingField pattern={secondaryField} />}
            <LandingSceneView scene={secondary.scene} />
          </div>
        </div>
      </div>
    </section>
  );
}

export type LandingRuntimeTarget = {
  readonly label: string;
  readonly detail: string;
};

export function LandingRuntimeBand({
  index,
  title,
  lead,
  chamberLabel,
  providers,
  connectMore,
  targets,
  appsMore,
}: {
  index: string;
  title: ReactNode;
  lead: ReactNode;
  chamberLabel: string;
  providers: readonly { readonly title: string; readonly detail: string }[];
  connectMore: { readonly label: string; readonly href: string };
  targets: readonly LandingRuntimeTarget[];
  appsMore: { readonly label: string; readonly href: string };
}): React.JSX.Element {
  const titleId = `${useId()}title`;
  const field = SCENE_FIELD[LANDING_SCENE.DEVICES];

  return (
    <section className="ui-landing-band ui-landing-runtime" aria-labelledby={titleId}>
      <GridJoints />
      <div className="ui-landing-runtime-grid">
        <div
          className="ui-landing-chamber ui-landing-runtime-stage"
          data-scene={LANDING_SCENE.DEVICES}
        >
          <div className="ui-landing-chamber-bar">
            <span className="ui-landing-chamber-label">{chamberLabel}</span>
            <span className="ui-landing-chamber-tag">MACOS · WEB · IOS</span>
          </div>
          <div className="ui-landing-stage" data-scene={LANDING_SCENE.DEVICES}>
            {field === null ? null : <LandingField pattern={field} />}
            <LandingSceneView scene={LANDING_SCENE.DEVICES} />
          </div>
        </div>
        <div className="ui-landing-runtime-ledger">
          <div className="ui-landing-runtime-cell">
            <SectionKicker index={index} />
            <h2 className="ui-landing-section-title" id={titleId}>
              {title}
            </h2>
            <p className="ui-landing-lead">{lead}</p>
          </div>
          <div className="ui-landing-runtime-cell">
            <div className="ui-landing-provider-row">
              <span className="ui-landing-provider-chip">
                <span className="ui-landing-provider-mark">
                  <HarnessMark provider={MODEL_PROVIDER.ANTHROPIC} />
                </span>
                Claude Code
              </span>
              <span className="ui-landing-provider-chip">
                <span className="ui-landing-provider-mark">
                  <HarnessMark provider={MODEL_PROVIDER.OPENAI} />
                </span>
                Codex
              </span>
            </div>
            <dl className="ui-landing-ledger-facts">
              {providers.map((item) => (
                <div key={item.title} className="ui-landing-ledger-fact">
                  <dt>{item.title}</dt>
                  <dd>{item.detail}</dd>
                </div>
              ))}
            </dl>
            <span className="ui-landing-section-more">
              <TextLink href={connectMore.href} height={TEXT_LINK_HEIGHT.CONTROL}>
                {connectMore.label} →
              </TextLink>
            </span>
          </div>
          <div className="ui-landing-runtime-cell">
            <div className="ui-landing-targets">
              {targets.map((target) => (
                <div key={target.label} className="ui-landing-target">
                  <p className="ui-landing-target-label">{target.label}</p>
                  <p className="ui-landing-target-detail">{target.detail}</p>
                </div>
              ))}
            </div>
            <span className="ui-landing-section-more">
              <TextLink href={appsMore.href} height={TEXT_LINK_HEIGHT.CONTROL}>
                {appsMore.label} →
              </TextLink>
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

export function LandingFacts({
  facts,
}: {
  facts: readonly { readonly title: string; readonly detail: ReactNode }[];
}): React.JSX.Element {
  return (
    <dl className="ui-landing-facts">
      {facts.map((fact) => (
        <div key={fact.title} className="ui-landing-fact">
          <dt>{fact.title}</dt>
          <dd>{fact.detail}</dd>
        </div>
      ))}
    </dl>
  );
}

const Y_COMBINATOR_ORANGE = "#FB651E";

function YCombinatorMark(): React.JSX.Element {
  return (
    <svg className="ui-landing-backer-mark" viewBox="0 0 16 16" aria-hidden="true">
      <rect width="16" height="16" rx="2" fill={Y_COMBINATOR_ORANGE} />
      <path d="M4.4 3.5h1.9L8 7.1l1.7-3.6h1.9L8.9 8.9v3.6H7.1V8.9Z" fill="#fff" />
    </svg>
  );
}

export function LandingBackedBy({ href }: { href: string }): React.JSX.Element {
  return (
    <a
      className="ui-landing-backer"
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label="Backed by Y Combinator"
    >
      <span className="ui-landing-backer-label">Backed by</span>
      <YCombinatorMark />
      <span className="ui-landing-backer-name">Combinator</span>
    </a>
  );
}

export type LandingMoreItem = {
  readonly id: string;
  readonly icon: ReactNode;
  readonly title: string;
  readonly words: string;
};

export function LandingMore({
  index,
  title,
  lead,
  items,
}: {
  index?: string | undefined;
  title: ReactNode;
  lead?: ReactNode;
  items: readonly LandingMoreItem[];
}): React.JSX.Element {
  const titleId = `${useId()}title`;

  return (
    <section className="ui-landing-band ui-landing-more" aria-labelledby={titleId}>
      <GridJoints />
      <div className="ui-landing-more-head">
        <div className="ui-landing-more-head-main">
          <SectionKicker index={index} />
          <h2 className="ui-landing-section-title" id={titleId}>
            {title}
          </h2>
        </div>
        {lead === undefined ? null : <p className="ui-landing-lead">{lead}</p>}
      </div>
      <ul className="ui-landing-more-grid">
        {items.map((item, position) => (
          <li key={item.id} className="ui-landing-more-tile">
            <div className="ui-landing-more-top">
              <span className="ui-landing-more-icon">
                <GlyphSlot size={ICON_SIZE.LARGE} ink={GLYPH_INK.INHERIT}>
                  {item.icon}
                </GlyphSlot>
              </span>
              <span className="ui-landing-more-num">{String(position + 1).padStart(2, "0")}</span>
            </div>
            <h3 className="ui-landing-more-name">{item.title}</h3>
            <p className="ui-landing-more-words">{item.words}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function LandingCastScope({
  cast,
  children,
}: {
  cast: LandingCast | undefined;
  children: ReactNode;
}): React.JSX.Element {
  if (cast === undefined) return <>{children}</>;

  return <LandingCastProvider value={cast}>{children}</LandingCastProvider>;
}

function LandingCommand({ label, command }: { label: string; command: string }): React.JSX.Element {
  return (
    <div className="ui-landing-command">
      <span className="ui-landing-command-label">{label}</span>
      <div className="ui-landing-command-box">
        <span className="ui-landing-command-prompt" aria-hidden="true">
          $
        </span>
        <code className="ui-landing-command-code">{command}</code>
        <CopyButton
          text={command}
          what="install command"
          size={BUTTON_SIZE.COMPACT}
          copy={writeClipboard}
        />
      </div>
    </div>
  );
}

export function LandingPage({
  bar,
  barCall,
  badge,
  specs,
  title,
  lead,
  actions,
  footnote,
  children,
  close,
  footer,
  cast,
}: {
  bar: ReactNode;
  barCall?: ReactNode;
  badge?: ReactNode;
  specs?: readonly string[] | undefined;
  title: ReactNode;
  lead?: ReactNode;
  actions: ReactNode;
  footnote?: ReactNode;
  children: ReactNode;
  close: {
    readonly kicker?: string | undefined;
    readonly title: ReactNode;
    readonly lead?: ReactNode;
    readonly actions: ReactNode;
    readonly command?: { readonly label: string; readonly value: string } | undefined;
  };
  footer: ReactNode;
  cast?: LandingCast | undefined;
}): React.JSX.Element {
  const closeId = `${useId()}close`;

  return (
    <SiteFrame bar={bar} barCall={barCall} footer={footer}>
      <LandingCastScope cast={cast}>
        <main className="ui-landing-shell">
          <div className="ui-landing-frame">
            <section className="ui-landing-hero">
              {badge === undefined && (specs === undefined || specs.length === 0) ? null : (
                <div className="ui-landing-telemetry">
                  <div className="ui-landing-telemetry-start">{badge}</div>
                  {specs === undefined || specs.length === 0 ? null : (
                    <ul className="ui-landing-specs" aria-label="Specifications">
                      {specs.map((spec) => (
                        <li key={spec} className="ui-landing-spec">
                          {spec}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              <div className="ui-landing-hero-header">
                <div className="ui-landing-hero-title-cell">
                  <h1 className="ui-landing-title">{title}</h1>
                </div>
                <div className="ui-landing-hero-side">
                  {lead === undefined ? null : <p className="ui-landing-hero-lead">{lead}</p>}
                  <div className="ui-landing-actions">{actions}</div>
                  {footnote === undefined ? null : (
                    <p className="ui-landing-hero-footnote">{footnote}</p>
                  )}
                </div>
              </div>
              <div className="ui-landing-hero-stage">
                <GridJoints />
                <div className="ui-landing-hero-field" aria-hidden="true">
                  <LandingField pattern={LANDING_FIELD.FLOW} />
                </div>
                <div className="ui-landing-hero-app">
                  <LandingHeroApp />
                </div>
              </div>
            </section>
            {children}
            <section className="ui-landing-band ui-landing-close" aria-labelledby={closeId}>
              <GridJoints />
              <div className="ui-landing-close-words">
                <SectionKicker index={close.kicker} />
                <h2 className="ui-landing-close-title" id={closeId}>
                  {close.title}
                </h2>
                {close.lead === undefined ? null : <p className="ui-landing-lead">{close.lead}</p>}
                <div className="ui-landing-actions">{close.actions}</div>
                {close.command === undefined ? null : (
                  <LandingCommand label={close.command.label} command={close.command.value} />
                )}
              </div>
              <div className="ui-landing-close-art">
                <div className="ui-landing-reticle" aria-hidden="true" />
                <MarkOrb />
              </div>
              <span className="ui-landing-joints ui-landing-joints-end" aria-hidden="true">
                <i className="ui-landing-joint ui-landing-joint-start" />
                <i className="ui-landing-joint ui-landing-joint-end" />
              </span>
            </section>
          </div>
          <SiteRule />
        </main>
      </LandingCastScope>
    </SiteFrame>
  );
}
