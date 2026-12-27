import { CHAT_THREAD_WORDS } from "@repo/features/manager-chat-view";
import { Badge, MARK_PROVIDER, PROVIDER_MARK_SIZE, ProviderMark, TextLink } from "@repo/ui";
import type { MouseEvent } from "react";

export function SlackThreadMark({
  href,
  onOpen,
}: {
  href?: string | undefined;
  onOpen?: ((href: string) => void) | undefined;
}): React.JSX.Element {
  const mark = (
    <Badge icon={<ProviderMark provider={MARK_PROVIDER.SLACK} size={PROVIDER_MARK_SIZE.CAPTION} />}>
      {CHAT_THREAD_WORDS.SLACK}
    </Badge>
  );

  if (href === undefined) return mark;

  const press =
    onOpen === undefined
      ? undefined
      : (event: MouseEvent<HTMLAnchorElement>) => {
          event.preventDefault();
          onOpen(href);
        };

  return (
    <TextLink href={href} newTab onClick={press}>
      {mark}
    </TextLink>
  );
}
