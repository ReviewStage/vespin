import { THEME } from "@repo/settings";
import { type ReactNode, useId } from "react";
import { ICON_SIZE } from "../../icons/icons.js";
import { MarkOrb } from "../../marks/mark-orb.js";
import { PROFILE, surfaceAttributes } from "../../tokens/surface.js";
import { GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { TEXT_LINK_HEIGHT, TextLink } from "../text-link/text-link.js";
import { type LandingCast, LandingCastProvider } from "./landing-desktop.js";
import { LandingPhone } from "./landing-devices.js";
import { LANDING_FIELD, LandingField, type LandingFieldPattern } from "./landing-field.js";
import { LandingHeroApp } from "./landing-hero.js";
import {
  LANDING_SCENE,
  type LandingScene,
  LandingSceneView,
  LandingTerminal,
} from "./landing-scenes.js";
import {
  LANDING_SHOT,
  LANDING_SHOT_GROUND,
  LandingShot,
  type LandingShotSource,
} from "./landing-shot.js";
import { SITE_LOOK, SiteFrame, SiteRule } from "./site-frame.js";

export type { LandingCast, LandingPerson } from "./landing-desktop.js";

export { SiteBarPages } from "./site-frame.js";

export {
  LANDING_SCENE,
  LANDING_SHOT,
  LANDING_SHOT_GROUND,
  type LandingScene,
  type LandingShotSource,
};

/** How a section stands: its words beside its stage, or over a stage the page's whole width. */
export const LANDING_SECTION_LAYOUT = {
  SIDE: "side",
  WIDE: "wide",
} as const;

export type LandingSectionLayout =
  (typeof LANDING_SECTION_LAYOUT)[keyof typeof LANDING_SECTION_LAYOUT];

/** What a section stands on: the page's paper, or a band of night across the page. */
export const LANDING_SECTION_GROUND = {
  PAPER: "paper",
  NIGHT: "night",
} as const;

export type LandingSectionGround =
  (typeof LANDING_SECTION_GROUND)[keyof typeof LANDING_SECTION_GROUND];

type LandingPicture = LandingShotSource & { readonly kind: typeof LANDING_SHOT.PICTURE };

/**
 * What a section shows: one of the drawn scenes, or a shot of the real app,
 * with a phone standing over its corner or the terminal that starts an agent
 * beside it.
 */
export type LandingStage =
  | { readonly scene: LandingScene }
  | {
      readonly shot: LandingShotSource;
      readonly phone?: LandingPicture | undefined;
      readonly terminal?: boolean | undefined;
    };

const NIGHT_SURFACE = surfaceAttributes(PROFILE.WEB, THEME.DARK);

const SCENE_FIELD: Readonly<Record<LandingScene, LandingFieldPattern | null>> = {
  [LANDING_SCENE.INBOX]: LANDING_FIELD.FLOW,
  [LANDING_SCENE.AGENTS]: LANDING_FIELD.WAVES,
  [LANDING_SCENE.AUTOMATIONS]: LANDING_FIELD.RINGS,
  [LANDING_SCENE.DEVICES]: LANDING_FIELD.FLOW,
  [LANDING_SCENE.KEYS]: null,
  [LANDING_SCENE.STARTS]: LANDING_FIELD.RINGS,
};

function LandingStageView({ stage }: { stage: LandingStage }): React.JSX.Element {
  if ("scene" in stage) {
    const field = SCENE_FIELD[stage.scene];

    return (
      <div className="ui-landing-stage" data-scene={stage.scene}>
        {field === null ? null : <LandingField pattern={field} />}
        <LandingSceneView scene={stage.scene} />
      </div>
    );
  }

  return (
    <div
      className="ui-landing-stage"
      data-shot={stage.shot.kind}
      data-phone={stage.phone !== undefined || undefined}
      data-terminal={stage.terminal === true || undefined}
    >
      <div className="ui-landing-rise">
        <LandingShot shot={stage.shot} />
      </div>
      {stage.phone === undefined ? null : (
        <div className="ui-landing-stage-phone">
          <LandingPhone label={stage.phone.label}>
            <img
              className="ui-landing-shot-phone-picture"
              src={stage.phone.src}
              width={stage.phone.width}
              height={stage.phone.height}
              alt=""
              loading="lazy"
            />
          </LandingPhone>
        </div>
      )}
      {stage.terminal === true ? (
        <div className="ui-landing-stage-terminal">
          <LandingTerminal />
        </div>
      ) : null}
    </div>
  );
}

export function LandingSection({
  title,
  lead,
  more,
  stage,
  layout = LANDING_SECTION_LAYOUT.SIDE,
  ground = LANDING_SECTION_GROUND.PAPER,
  aside,
}: {
  title: ReactNode;
  lead: ReactNode;
  more?: { readonly label: string; readonly href: string } | undefined;
  stage: LandingStage;
  layout?: LandingSectionLayout | undefined;
  ground?: LandingSectionGround | undefined;
  aside?: ReactNode;
}): React.JSX.Element {
  const titleId = `${useId()}title`;
  const surface = ground === LANDING_SECTION_GROUND.NIGHT ? NIGHT_SURFACE : undefined;

  return (
    <section
      className="ui-landing-section"
      aria-labelledby={titleId}
      data-layout={layout}
      data-ground={ground}
      {...surface}
    >
      <SiteRule />
      <div className="ui-landing-section-body">
        <div className="ui-landing-section-words">
          <h2 className="ui-landing-section-title" id={titleId}>
            {title}
          </h2>
          <div className="ui-landing-section-say">
            <p className="ui-landing-lead">{lead}</p>
            {more === undefined ? null : (
              <TextLink href={more.href} height={TEXT_LINK_HEIGHT.CONTROL}>
                {more.label} →
              </TextLink>
            )}
            {aside}
          </div>
        </div>
        <LandingStageView stage={stage} />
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
  heroShot,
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
  /** A shot of the real app under the line, on the landing's paper, in place of the drawn replica. */
  heroShot?: LandingShotSource | undefined;
}): React.JSX.Element {
  const closeId = `${useId()}close`;

  return (
    <SiteFrame
      bar={bar}
      barCall={barCall}
      footer={footer}
      look={heroShot === undefined ? SITE_LOOK.PLAIN : SITE_LOOK.PAPER}
    >
      <LandingCastScope cast={cast}>
        <main>
          <div className="ui-landing-hero">
            <div className="ui-landing-hero-words">
              {badge === undefined ? null : <div className="ui-landing-hero-badge">{badge}</div>}
              <h1 className="ui-landing-title">{title}</h1>
              <div className="ui-landing-hero-row">
                {lead === undefined ? null : <p className="ui-landing-hero-lead">{lead}</p>}
                <div className="ui-landing-actions">{actions}</div>
              </div>
            </div>
            <div className="ui-landing-hero-stage">
              {heroShot === undefined ? (
                <div className="ui-landing-hero-app">
                  <LandingHeroApp />
                </div>
              ) : (
                <div className="ui-landing-hero-shot">
                  <LandingShot shot={heroShot} />
                </div>
              )}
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
