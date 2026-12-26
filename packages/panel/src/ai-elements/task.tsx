import {
  cn,
  DISCLOSURE_TURN,
  DisclosureChevron,
  GlyphSlot,
  OneLine,
  useDisclosurePreviewShown,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import type { ComponentProps, ReactNode } from "react";
import { FIND_DETAIL, FindDetailFolds } from "../find-in-tab.js";
import { Fold, FoldBody, type FoldProps } from "./fold.js";
import { ToolSummary } from "./tool.js";

export type TaskProps = Omit<FoldProps, "className">;

export function Task({ defaultOpen = true, children, ...props }: TaskProps): ReactNode {
  return (
    <FindDetailFolds>
      <Fold className="text-caption-inline" defaultOpen={defaultOpen} {...FIND_DETAIL} {...props}>
        {children}
      </Fold>
    </FindDetailFolds>
  );
}

export interface TaskTriggerProps {
  icon: ReactNode;
  title: string;
  preview?: string | undefined;
  status?: ReactNode;
}

export function TaskTrigger({ icon, title, preview, status }: TaskTriggerProps): ReactNode {
  const shown = useDisclosurePreviewShown(true) ? preview : undefined;

  return (
    <ToolSummary>
      <GlyphSlot>{icon}</GlyphSlot>
      <span className="flex min-w-0 flex-1 items-center gap-tight-gap">
        <span className="flex-none text-foreground">
          {shown === undefined ? title.replace(/:$/u, "") : `${title} `}
        </span>
        {shown === undefined ? null : (
          <OneLine className="min-w-0">
            <ReplayPrivate>{shown}</ReplayPrivate>
          </OneLine>
        )}
        <DisclosureChevron turn={DISCLOSURE_TURN.DOWN} />
      </span>
      {status}
    </ToolSummary>
  );
}

export function TaskContent({ children }: { children: ReactNode }): ReactNode {
  return (
    <FoldBody className="mt-list-gap mr-0 mb-tight-gap ml-transcript-gutter border-border border-l-2 pl-ui-12 select-text">
      {children}
    </FoldBody>
  );
}

export type TaskItemProps = ComponentProps<"li">;

export function TaskItem({ className, children, ...props }: TaskItemProps): ReactNode {
  return (
    <li className={cn("flex items-start gap-icon-gap", className)} {...props}>
      {children}
    </li>
  );
}
