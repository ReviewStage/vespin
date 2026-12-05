import { type ReactNode, useId } from "react";
import { ICON_SIZE } from "../../icons/icons.js";
import { MarkOrb } from "../../marks/mark-orb.js";
import { GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";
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

function GridJoints({ end = false }: { end?: boolean | undefined }): React.JSX.Element {
  return (
    <span
      className={end ? "ui-landing-joints ui-landing-joints-end" : "ui-landing-joints"}
      aria-hidden="true"
    >
      <i className="ui-landing-joint ui-landing-joint-start" />
      <i className="ui-landing-joint ui-landing-joint-end" />
    </span>
  );
}

export function LandingSection({
  title,
  lead,
  more,
  scene,
  aside,
}: {
  title: ReactNode;
  lead: ReactNode;
  more?: { readonly label: string; readonly href: string } | undefined;
  scene: LandingScene;
  aside?: ReactNode;
}): React.JSX.Element {
  const titleId = `${useId()}title`;
  const field = SCENE_FIELD[scene];

  const stage = (
    <div className="ui-landing-chamber" data-scene={scene}>
      <div className="ui-landing-stage" data-scene={scene}>
        {field === null ? null : <LandingField pattern={field} />}
        <LandingSceneView scene={scene} />
      </div>
    </div>
  );

  return (
    <section
      className="ui-landing-band ui-landing-section"
      data-scene={scene}
      aria-labelledby={titleId}
    >
      <GridJoints />
      <div className="ui-landing-section-body" data-scene={scene}>
        <div className="ui-landing-section-words">
          <h2 className="ui-landing-section-title" id={titleId}>
            {title}
          </h2>
          <div className="ui-landing-section-copy">
            <p className="ui-landing-lead">{lead}</p>
            {more === undefined ? null : (
              <span className="ui-landing-section-more">
                <TextLink href={more.href} height={TEXT_LINK_HEIGHT.CONTROL}>
                  {more.label} →
                </TextLink>
              </span>
            )}
            {aside}
          </div>
        </div>
        {stage}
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
      Backed by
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
  title,
  items,
}: {
  title: ReactNode;
  items: readonly LandingMoreItem[];
}): React.JSX.Element {
  const titleId = `${useId()}title`;

  return (
    <section className="ui-landing-band ui-landing-more" aria-labelledby={titleId}>
      <GridJoints />
      <div className="ui-landing-more-head">
        <h2 className="ui-landing-section-title" id={titleId}>
          {title}
        </h2>
      </div>
      <ul className="ui-landing-more-grid">
        {items.map((item) => (
          <li key={item.id} className="ui-landing-more-tile">
            <span className="ui-landing-more-icon">
              <GlyphSlot size={ICON_SIZE.LARGE} ink={GLYPH_INK.INHERIT}>
                {item.icon}
              </GlyphSlot>
            </span>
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

export function LandingPage({
  bar,
  barCall,
  badge,
  title,
  lead,
  actions,
  children,
  close,
  footer,
  cast,
}: {
  bar: ReactNode;
  barCall?: ReactNode;
  badge?: ReactNode;
  title: ReactNode;
  lead?: ReactNode;
  actions: ReactNode;
  children: ReactNode;
  close: { readonly title: ReactNode; readonly lead?: ReactNode; readonly actions: ReactNode };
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
              {badge === undefined ? null : (
                <div className="ui-landing-hero-badge-bar">{badge}</div>
              )}
              <div className="ui-landing-hero-header">
                <div className="ui-landing-hero-title-cell">
                  <h1 className="ui-landing-title">{title}</h1>
                </div>
                <div className="ui-landing-hero-side">
                  {lead === undefined ? null : <p className="ui-landing-hero-lead">{lead}</p>}
                  <div className="ui-landing-actions">{actions}</div>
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
                <h2 className="ui-landing-close-title" id={closeId}>
                  {close.title}
                </h2>
                {close.lead === undefined ? null : <p className="ui-landing-lead">{close.lead}</p>}
                <div className="ui-landing-actions">{close.actions}</div>
              </div>
              <div className="ui-landing-close-art">
                <div className="ui-landing-reticle" aria-hidden="true" />
                <MarkOrb />
              </div>
              <GridJoints end />
            </section>
          </div>
          <SiteRule />
        </main>
      </LandingCastScope>
    </SiteFrame>
  );
}
