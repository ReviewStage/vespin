export function syncsInOrder(sync: (content: string) => Promise<void>): (content: string) => void {
  let last = Promise.resolve();

  return (content) => {
    last = last
      .then(() => sync(content))
      .catch((cause: unknown) => console.error("The Live Activity was not synced.", cause));
  };
}
