interface UsageDataTransportOptions {
  readonly shouldSend: () => boolean;
  readonly shouldStore: () => boolean;
}

export function usageDataTransportOptions(
  sharesUsageData: () => boolean | undefined,
): UsageDataTransportOptions {
  return {
    shouldSend: () => sharesUsageData() === true,
    shouldStore: () => sharesUsageData() !== false,
  };
}
