export interface CodeToken {
  readonly text: string;
  readonly color?: string | undefined;
  readonly lightColor?: string | undefined;
}

export type CodeLines = readonly (readonly CodeToken[])[];
