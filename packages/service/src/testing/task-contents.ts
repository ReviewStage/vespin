import { type DescriptionNote, NOTE_KIND } from "@repo/features/description-notes";

export function added(section: string, text: string): DescriptionNote {
  return { kind: NOTE_KIND.ADD, section, text };
}
