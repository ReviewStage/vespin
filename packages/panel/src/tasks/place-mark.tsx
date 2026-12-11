import type { Entity } from "@repo/features/entity-kind";
import type { ReactNode } from "react";
import { entityMark } from "../entities/entity-mark.js";
import { useKnownNames } from "./use-known-names.js";

export function PlaceMark({ entity, name }: { entity: Entity; name: string }): ReactNode {
  const known = useKnownNames();

  return entityMark(entity, { name, known, workspace: "", tiles: undefined, standing: undefined });
}
