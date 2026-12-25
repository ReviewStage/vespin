import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { ICON_SIZE } from "../../icons/icons.js";
import { MarkOrb } from "../../marks/mark-orb.js";
import { GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { TextReveal } from "../text-reveal/text-reveal.js";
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
  [LANDING_SCENE.CHIEF]: LANDING_FIELD.WAVES,
  [LANDING_SCENE.MANAGERS]: LANDING_FIELD.RINGS,
  [LANDING_SCENE.DEVICES]: LANDING_FIELD.FLOW,
  [LANDING_SCENE.KEYS]: null,
  [LANDING_SCENE.STARTS]: LANDING_FIELD.RINGS,
};

export function LandingSection({
  title,
  lead,
  scene,
  aside,
}: {
  title: ReactNode;
  lead: ReactNode;
  scene: LandingScene;
  aside?: ReactNode;
}): React.JSX.Element {
  const titleId = `${useId()}title`;
  const field = SCENE_FIELD[scene];

  const stage = (
    <div className="ui-landing-stage" data-scene={scene}>
      {field === null ? null : <LandingField pattern={field} />}
      <LandingSceneView scene={scene} />
    </div>
  );

  return (
    <section className="ui-landing-section" aria-labelledby={titleId}>
      <SiteRule />
      <div className="ui-landing-section-body">
        <div className="ui-landing-section-words">
          <h2 className="ui-landing-section-title" id={titleId}>
            {title}
          </h2>
          <p className="ui-landing-lead">{lead}</p>
          {aside}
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
    <section className="ui-landing-more" aria-labelledby={titleId}>
      <SiteRule />
      <div className="ui-landing-more-body">
        <h2 className="ui-landing-section-title" id={titleId}>
          {title}
        </h2>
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
      </div>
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
  title: string;
  lead?: ReactNode;
  actions: ReactNode;
  children: ReactNode;
  close: { readonly title: ReactNode; readonly lead?: ReactNode; readonly actions: ReactNode };
  footer: ReactNode;
  cast?: LandingCast | undefined;
}): React.JSX.Element {
  const closeId = `${useId()}close`;
  const heroRef = useRef<HTMLDivElement>(null);
  const [heroShown, setHeroShown] = useState(false);

  useEffect(() => {
    const el = heroRef.current;

    if (!el || typeof IntersectionObserver === "undefined") {
      setHeroShown(true);

      return undefined;
    }

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            setHeroShown(true);
            io.disconnect();
          }
        }
      },
      { threshold: 0 },
    );

    io.observe(el);

    return () => io.disconnect();
  }, []);

  return (
    <SiteFrame bar={bar} barCall={barCall} footer={footer}>
      <LandingCastScope cast={cast}>
        <main>
          <div ref={heroRef} className="ui-landing-hero" data-shown={heroShown ? "" : undefined}>
            <div className="ui-landing-hero-words">
              {badge === undefined ? null : <div className="ui-landing-hero-badge">{badge}</div>}
              <TextReveal as="h1" className="ui-landing-title" text={title} />
              <div className="ui-landing-hero-row">
                {lead === undefined ? null : <p className="ui-landing-hero-lead">{lead}</p>}
                <div className="ui-landing-actions">{actions}</div>
              </div>
            </div>
            <div className="ui-landing-hero-stage">
              <div className="ui-landing-hero-app">
                <LandingHeroApp />
              </div>
            </div>
          </div>
          {children}
          <SiteRule />
          <section className="ui-landing-close" aria-labelledby={closeId}>
            <div className="ui-landing-close-words">
              <h2 className="ui-landing-close-title" id={closeId}>
                {close.title}
              </h2>
              {close.lead === undefined ? null : <p className="ui-landing-lead">{close.lead}</p>}
              <div className="ui-landing-actions">{close.actions}</div>
            </div>
            <div className="ui-landing-close-art">
              <MarkOrb />
            </div>
          </section>
        </main>
      </LandingCastScope>
    </SiteFrame>
  );
}
