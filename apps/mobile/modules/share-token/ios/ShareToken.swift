import Foundation
import Security

public enum ShareToken {
  private static let groupKey = "VespinShareKeychainGroup"
  private static let service = "dev.vespin.ios.share"
  private static let account = "access-token"
  private static let tokensAccount = "account-tokens"
  public static let tokensChanged = "dev.vespin.ios.share.tokens-changed"

  private struct Kept: Codable {
    let token: String
    let expiresAt: Double
  }

  private static func query(_ named: String) -> [String: Any]? {
    guard let group = Bundle.main.object(forInfoDictionaryKey: groupKey) as? String, !group.isEmpty
    else { return nil }
    return [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: named,
      kSecAttrAccessGroup as String: group,
      kSecAttrSynchronizable as String: false,
    ]
  }

  private static func readData(_ named: String) -> Data? {
    guard var query = query(named) else { return nil }
    query[kSecReturnData as String] = true
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    var found: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess else { return nil }
    return found as? Data
  }

  private static func update(_ named: String, _ data: Data) -> OSStatus {
    guard let query = query(named) else { return errSecMissingEntitlement }
    return SecItemUpdate(query as CFDictionary, [kSecValueData as String: data] as CFDictionary)
  }

  private static func add(_ named: String, _ data: Data) -> Bool {
    guard var item = query(named) else { return false }
    item[kSecValueData as String] = data
    item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    return SecItemAdd(item as CFDictionary, nil) == errSecSuccess
  }

  private static func remove(_ named: String) -> Bool {
    guard let query = query(named) else { return false }
    let deleted = SecItemDelete(query as CFDictionary)
    return deleted == errSecSuccess || deleted == errSecItemNotFound
  }

  private static func kept(_ token: String, expiresAt: Double) -> Data? {
    try? JSONEncoder().encode(Kept(token: token, expiresAt: expiresAt))
  }

  @discardableResult
  static func keep(_ token: String?, expiresAt: Double?) -> Bool {
    let removed = remove(account)
    guard let token, let expiresAt else { return removed }
    guard let data = kept(token, expiresAt: expiresAt) else { return false }
    return add(account, data)
  }

  public static func read() -> String? {
    guard let data = readData(account),
      let kept = try? JSONDecoder().decode(Kept.self, from: data),
      kept.expiresAt > Date().timeIntervalSince1970 * 1000
    else { return nil }
    return kept.token
  }

  public static func tokens() -> String? {
    readData(tokensAccount).flatMap { String(data: $0, encoding: .utf8) }
  }

  static func keepTokens(_ text: String) -> Bool {
    let data = Data(text.utf8)
    let updated = update(tokensAccount, data)
    if updated == errSecSuccess { return true }
    return updated == errSecItemNotFound && add(tokensAccount, data)
  }

  static func clearTokens() -> Bool {
    remove(tokensAccount)
  }

  public static func keepRenewed(_ text: String, token: String, expiresAt: Double) -> Bool {
    guard update(tokensAccount, Data(text.utf8)) == errSecSuccess else { return false }
    CFNotificationCenterPostNotification(
      CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(tokensChanged as CFString),
      nil, nil, true)
    return keep(token, expiresAt: expiresAt)
  }
}
