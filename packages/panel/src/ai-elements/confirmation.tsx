import {
  Button,
  CARD_CORNER,
  CARD_ELEMENT,
  CARD_PADDING,
  Card,
  Inline,
  JUSTIFY,
  Text,
} from "@repo/ui";
import { type ComponentProps, createContext, type ReactNode, useContext, useId } from "react";

const ConfirmationTitleId = createContext<string | undefined>(undefined);

export function Confirmation({ children }: { children: ReactNode }): ReactNode {
  const titleId = useId();

  return (
    <ConfirmationTitleId value={titleId}>
      <Card
        as={CARD_ELEMENT.SECTION}
        corner={CARD_CORNER.CONTROL}
        padding={CARD_PADDING.NONE}
        className="flex flex-col gap-control-gap p-ui-12"
        aria-labelledby={titleId}
      >
        {children}
      </Card>
    </ConfirmationTitleId>
  );
}

export function ConfirmationTitle({ children }: { children: ReactNode }): ReactNode {
  return <Text id={useContext(ConfirmationTitleId)}>{children}</Text>;
}

export function ConfirmationActions({ children }: { children: ReactNode }): ReactNode {
  return <Inline justify={JUSTIFY.END}>{children}</Inline>;
}

export function ConfirmationAction(props: ComponentProps<typeof Button>): ReactNode {
  return <Button {...props} />;
}
