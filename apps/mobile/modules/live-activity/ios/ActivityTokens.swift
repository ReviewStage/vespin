import Foundation

struct ActivityTokens {
  private static let heldKey = "dev.vespin.live-activity.tokens"
  private static let sentKey = "dev.vespin.live-activity.sent-tokens"

  private let defaults: UserDefaults
  private(set) var held: [String: String] = [:]
  private var sent: Set<String> = []

  init(defaults: UserDefaults = .standard) {
    self.defaults = defaults
  }

  var unsent: [String] {
    held.values.filter { !sent.contains($0) }
  }

  mutating func restore(standing: Set<String>) {
    let kept = defaults.dictionary(forKey: Self.heldKey) as? [String: String] ?? [:]
    held = kept.filter { standing.contains($0.key) }
    sent = Set(defaults.stringArray(forKey: Self.sentKey) ?? [])
    save()
  }

  mutating func hold(_ token: String, for id: String) {
    held[id] = token
    save()
  }

  @discardableResult
  mutating func drop(_ id: String) -> String? {
    let token = held.removeValue(forKey: id)
    save()
    return token
  }

  mutating func answered(_ token: String, status: Int?) {
    guard let status, (200..<300).contains(status) else { return }
    sent.insert(token)
    save()
  }

  private mutating func save() {
    sent.formIntersection(held.values)
    defaults.set(held, forKey: Self.heldKey)
    defaults.set(Array(sent), forKey: Self.sentKey)
  }
}
