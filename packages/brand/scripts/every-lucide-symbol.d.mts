export declare const lucideAssetName: (icon: string) => string;

export declare function everyLucideSymbol(
  held?: ReadonlySet<string>,
): Promise<readonly { name: string; svg: string }[]>;

export declare function everyLucideName(): Promise<readonly string[]>;
