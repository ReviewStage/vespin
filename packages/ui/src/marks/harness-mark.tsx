import {
  CLAUDE_PATH,
  CLAUDE_VIEW_BOX,
  CURSOR_PATH,
  GEMINI_GRADIENT,
  GEMINI_PATH,
  GEMINI_VIEW_BOX,
  OPENAI_PATH,
  OPENAI_VIEW_BOX,
} from "@repo/brand/provider-marks";
import { MODEL_PROVIDER, type ModelProvider } from "@repo/features/models-wire";
import React, { useId } from "react";

// `tsx` executes imported workspace-package JSX with the classic runtime.
void React;

/**
 * harness-mark.tsx -- the mark of the harness a coding agent's model runs in: Claude's spark for Anthropic's models, OpenAI's blossom for OpenAI's, Cursor's cube for Cursor's, Gemini's spark for Google's.
 *
 * One mark per company, the same on an agent, its models, and the plans and
 * keys that pay for it, as Zed, VS Code, and GitHub draw them (the developer,
 * Nov 25, 2026). Claude's spark is Anthropic's own, in its own clay. OpenAI's
 * blossom and Cursor's cube are one ink each, as their brand files draw them,
 * in the text's own. Gemini's spark keeps Google's own blue to violet, as
 * its product icon draws it. Every path is `@repo/brand`'s, which the iOS app's agent
 * tile draws too. Each fills the glyph cell of the row, tab, or chip it
 * leads, which sizes it.
 */

/**
 * Gemini's spark in Google's gradient, the one drawing of it, which
 * `ProviderMark` draws too; its gradient's id is this mark's own, so two
 * marks on a page never share one.
 */
export function GeminiSpark({
  className,
  provider,
}: {
  readonly className: string;
  readonly provider?: ModelProvider | undefined;
}): React.JSX.Element {
  const gradient = useId();

  return (
    <svg
      className={className}
      data-provider={provider}
      viewBox={GEMINI_VIEW_BOX}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient
          id={gradient}
          x1={GEMINI_GRADIENT.x1}
          y1={GEMINI_GRADIENT.y1}
          x2={GEMINI_GRADIENT.x2}
          y2={GEMINI_GRADIENT.y2}
          gradientTransform={GEMINI_GRADIENT.transform}
          gradientUnits="userSpaceOnUse"
        >
          {GEMINI_GRADIENT.stops.map(({ offset, color }) => (
            <stop key={offset} offset={offset} stopColor={color} />
          ))}
        </linearGradient>
      </defs>
      <path fill={`url(#${gradient})`} d={GEMINI_PATH} />
    </svg>
  );
}

/** The mark of the harness a provider's models run in, for the rows, tabs, and chips that name an agent or a model. */
export function HarnessMark({ provider }: { readonly provider: ModelProvider }): React.JSX.Element {
  if (provider === MODEL_PROVIDER.OPENAI) {
    return (
      <svg
        className="ui-harness-mark"
        data-provider={provider}
        viewBox={OPENAI_VIEW_BOX}
        aria-hidden="true"
        focusable="false"
      >
        <path fill="currentColor" d={OPENAI_PATH} />
      </svg>
    );
  }

  if (provider === MODEL_PROVIDER.CURSOR) {
    return (
      <svg
        className="ui-harness-mark"
        data-provider={provider}
        viewBox="0 0 24 24"
        aria-hidden="true"
        focusable="false"
      >
        <path fill="currentColor" d={CURSOR_PATH} />
      </svg>
    );
  }

  if (provider === MODEL_PROVIDER.GOOGLE)
    return <GeminiSpark className="ui-harness-mark" provider={provider} />;

  return (
    <svg
      className="ui-harness-mark"
      data-provider={provider}
      viewBox={CLAUDE_VIEW_BOX}
      aria-hidden="true"
      focusable="false"
    >
      <path fill="#D97757" d={CLAUDE_PATH} />
    </svg>
  );
}
