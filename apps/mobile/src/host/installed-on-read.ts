export function installedOnRead<Target extends object>(
  target: Target,
  name: keyof Target,
  install: () => void,
): void {
  const native = Object.getOwnPropertyDescriptor(target, name);

  const settle = (): void => {
    if (native === undefined) Reflect.deleteProperty(target, name);
    else Object.defineProperty(target, name, native);
  };

  Object.defineProperty(target, name, {
    configurable: true,
    get: () => {
      settle();
      install();

      return target[name];
    },
  });
}
