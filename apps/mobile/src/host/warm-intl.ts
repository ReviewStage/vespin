const DRAWN_WITH = ["PluralRules", "NumberFormat", "DateTimeFormat"] as const;

export function warmIntl(): void {
  const warmNext = (at: number): void => {
    const name = DRAWN_WITH[at];

    if (name === undefined) return;

    requestIdleCallback(() => {
      void Intl[name];
      warmNext(at + 1);
    });
  };

  warmNext(0);
}
