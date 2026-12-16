import { isRecord, isWireString } from "@repo/wire";
import type { AgentTranscriptMessage } from "./agent-wire.js";
import { chipBase64, type FileChip } from "./attachment-model.js";
import { keptPictureIdOf, keptPictureSizeOf } from "./conversation-picture-wire.js";
import type { RecordingComparisonWire } from "./recording-wire.js";

const FILE_PART = "file";

export interface MessageFileChip extends FileChip {
  readonly pictureId?: string;
  readonly width?: number;
  readonly height?: number;
  readonly wireComparison?: RecordingComparisonWire | undefined;
}

export function messageFileChips(message: AgentTranscriptMessage): MessageFileChip[] {
  return message.parts.flatMap((part): MessageFileChip[] => {
    if (!isRecord(part) || part.type !== FILE_PART || !isWireString(part.mediaType)) return [];

    const chip = {
      name: isWireString(part.filename) ? part.filename : part.mediaType,
      mediaType: part.mediaType,
      url: isWireString(part.url) ? part.url : "",
    };

    const keptId = keptPictureIdOf(part.providerMetadata);

    if (keptId === undefined) return [chip];

    if (chipBase64(chip) !== "") return [{ ...chip, mediaId: keptId }];

    return [
      { ...chip, pictureId: keptId, mediaId: keptId, ...keptPictureSizeOf(part.providerMetadata) },
    ];
  });
}
