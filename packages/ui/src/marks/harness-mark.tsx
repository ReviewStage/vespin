import {
  CLAUDE_PATH,
  CLAUDE_VIEW_BOX,
  CURSOR_PATH,
  GROK_PATH,
  GROK_VIEW_BOX,
  OPENAI_PATH,
  OPENAI_VIEW_BOX,
} from "@repo/brand/provider-marks";
import { MODEL_PROVIDER, type ModelProvider } from "@repo/features/models-wire";
import React from "react";
import { GeminiSpark } from "./gemini-spark.js";

void React;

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

  if (provider === MODEL_PROVIDER.XAI) {
    return (
      <svg
        className="ui-harness-mark"
        data-provider={provider}
        viewBox={GROK_VIEW_BOX}
        aria-hidden="true"
        focusable="false"
      >
        <path fill="currentColor" d={GROK_PATH} />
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
