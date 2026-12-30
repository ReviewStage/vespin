import { type NativeModule, requireNativeModule } from "expo";
import { useEffect, useState } from "react";
import type { CodeRun } from "./code-runs-model.js";

export const CODE_LANGUAGE = { BASH: "bash" } as const;

export type CodeLanguage = (typeof CODE_LANGUAGE)[keyof typeof CODE_LANGUAGE];

declare class DiffViewModule extends NativeModule {
  colorRuns(code: string, language: CodeLanguage): Promise<readonly CodeRun[]>;
}

const highlighter = () => requireNativeModule<DiffViewModule>("DiffView");

interface ColoredCode {
  readonly code: string;
  readonly runs: readonly CodeRun[];
}

const NO_RUNS: readonly CodeRun[] = [];

export function useCodeRuns(code: string, language: CodeLanguage | undefined): readonly CodeRun[] {
  const [colored, setColored] = useState<ColoredCode | undefined>(undefined);

  useEffect(() => {
    if (language === undefined) return undefined;
    let held = true;

    highlighter()
      .colorRuns(code, language)
      .then((runs) => {
        if (held) setColored({ code, runs });
      })
      .catch((cause: unknown) => console.error("The code was not colored.", cause));

    return () => {
      held = false;
    };
  }, [code, language]);

  return colored?.code === code ? colored.runs : NO_RUNS;
}
