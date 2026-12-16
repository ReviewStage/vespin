import ExpoModulesCore

private let tokensChangedEvent = "onTokensChanged"

public final class ShareTokenModule: Module {
  private var observing = false

  private var center: CFNotificationCenter { CFNotificationCenterGetDarwinNotifyCenter() }

  private func tellTokensChanged() {
    sendEvent(tokensChangedEvent, [:])
  }

  public func definition() -> ModuleDefinition {
    Name("ShareToken")

    Events(tokensChangedEvent)

    OnStartObserving(tokensChangedEvent) {
      guard !self.observing else { return }
      self.observing = true
      CFNotificationCenterAddObserver(
        self.center, Unmanaged.passUnretained(self).toOpaque(),
        { _, observer, _, _, _ in
          guard let observer else { return }
          Unmanaged<ShareTokenModule>.fromOpaque(observer).takeUnretainedValue().tellTokensChanged()
        },
        ShareToken.tokensChanged as CFString, nil, .deliverImmediately)
    }

    OnStopObserving(tokensChangedEvent) {
      guard self.observing else { return }
      self.observing = false
      CFNotificationCenterRemoveObserver(
        self.center, Unmanaged.passUnretained(self).toOpaque(),
        CFNotificationName(ShareToken.tokensChanged as CFString), nil)
    }

    Function("keep") { (token: String?, expiresAt: Double?) -> Bool in
      ShareToken.keep(token, expiresAt: expiresAt)
    }

    AsyncFunction("readTokens") { () -> String? in
      ShareToken.tokens()
    }

    AsyncFunction("keepTokens") { (text: String) -> Bool in
      ShareToken.keepTokens(text)
    }

    AsyncFunction("clearTokens") { () -> Bool in
      ShareToken.clearTokens()
    }
  }
}
