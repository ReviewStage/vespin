import { formatCompact } from "@repo/features/number-format";
import {
  Fact,
  HoverPopover,
  HoverPopoverContent,
  type HoverPopoverContentProps,
  HoverPopoverTrigger,
  IconButton,
  ProgressRing,
  type ProgressRingTone,
} from "@repo/ui";
import { createContext, type ReactNode, use, useMemo } from "react";

interface ContextUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedInputTokens?: number | undefined;
  readonly cacheWriteTokens?: number | undefined;
}

interface ContextSchema {
  readonly usedTokens: number;
  readonly maxTokens: number;
  readonly usage: ContextUsage;
}

const ContextContext = createContext<ContextSchema | null>(null);

function useContextValue(): ContextSchema {
  const context = use(ContextContext);

  if (context === null) throw new Error("Context components must be used within Context");

  return context;
}

export type ContextProps = ContextSchema & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
};

export function Context({
  usedTokens,
  maxTokens,
  usage,
  open,
  onOpenChange,
  children,
}: ContextProps): ReactNode {
  const value = useMemo(() => ({ usedTokens, maxTokens, usage }), [usedTokens, maxTokens, usage]);

  return (
    <ContextContext value={value}>
      <HoverPopover open={open} onOpenChange={onOpenChange}>
        {children}
      </HoverPopover>
    </ContextContext>
  );
}

export function ContextTrigger({
  label,
  description,
  tone,
}: {
  label: string;
  description: string;
  tone: ProgressRingTone;
}): ReactNode {
  const { usedTokens, maxTokens } = useContextValue();

  return (
    <HoverPopoverTrigger
      render={
        <IconButton
          icon={<ProgressRing share={usedTokens / maxTokens} tone={tone} />}
          label={label}
          aria-description={description}
        />
      }
    />
  );
}

export type ContextContentProps = Pick<HoverPopoverContentProps, "label" | "anchor" | "children">;

export function ContextContent({ children, ...props }: ContextContentProps): ReactNode {
  return (
    <HoverPopoverContent side="top" align="end" {...props}>
      <div className="flex min-h-0 w-popover-regular max-w-(--available-width) flex-col divide-y divide-border overflow-y-auto overscroll-contain text-caption">
        {children}
      </div>
    </HoverPopoverContent>
  );
}

export function ContextContentHeader({ children }: { children: ReactNode }): ReactNode {
  const { usedTokens, maxTokens } = useContextValue();

  return (
    <div className="flex flex-col gap-control-gap p-card-inset-snug">
      <p className="m-0 flex justify-between gap-control-gap tabular-nums">
        <span className="font-ui-semibold">
          Context {Math.round((usedTokens / maxTokens) * 100)}% full
        </span>
        <span className="text-muted-foreground">
          {formatCompact(usedTokens)} / {formatCompact(maxTokens)} tokens
        </span>
      </p>
      {children}
    </div>
  );
}

export function ContextContentBody({ children }: { children: ReactNode }): ReactNode {
  return <div className="p-card-inset-snug">{children}</div>;
}

export function ContextContentFooter({ children }: { children: ReactNode }): ReactNode {
  return <div className="bg-secondary p-card-inset-snug">{children}</div>;
}

function Tokens({ label, tokens }: { label: string; tokens: number | undefined }): ReactNode {
  return tokens === undefined ? null : <Fact label={label}>{formatCompact(tokens)}</Fact>;
}

export function ContextInputUsage(): ReactNode {
  return <Tokens label="Last step's input" tokens={useContextValue().usage.inputTokens} />;
}

export function ContextOutputUsage(): ReactNode {
  return <Tokens label="Last step's output" tokens={useContextValue().usage.outputTokens} />;
}

export function ContextCacheUsage(): ReactNode {
  const { cachedInputTokens, cacheWriteTokens } = useContextValue().usage;

  return (
    <>
      <Tokens label="Read from cache" tokens={cachedInputTokens} />
      <Tokens label="Written to cache" tokens={cacheWriteTokens || undefined} />
    </>
  );
}
