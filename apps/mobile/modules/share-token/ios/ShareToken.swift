import Foundation
import Security

public enum ShareToken {
  private static let groupKey = "VespinShareKeychainGroup"
  private static let service = "dev.vespin.ios.share"
  private static let account = "access-token"

  private struct Kept: Codable {
    let token: String
    let expiresAt: Double
  }

  private static func query() -> [String: Any]? {
    guard let group = Bundle.main.object(forInfoDictionaryKey: groupKey) as? String, !group.isEmpty
    else { return nil }
    return [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: account,
      kSecAttrAccessGroup as String: group,
      kSecAttrSynchronizable as String: false,
    ]
  }

  @discardableResult
  static func keep(_ token: String?, expiresAt: Double?) -> Bool {
    guard let query = query() else { return false }
    let deleted = SecItemDelete(query as CFDictionary)
    guard let token, let expiresAt else { return deleted == errSecSuccess || deleted == errSecItemNotFound }
    guard let data = try? JSONEncoder().encode(Kept(token: token, expiresAt: expiresAt)) else {
      return false
    }
    var item = query
    item[kSecValueData as String] = data
    item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    return SecItemAdd(item as CFDictionary, nil) == errSecSuccess
  }

  public static func read() -> String? {
    guard var query = query() else { return nil }
    query[kSecReturnData as String] = true
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    var found: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess,
      let data = found as? Data, let kept = try? JSONDecoder().decode(Kept.self, from: data),
      kept.expiresAt > Date().timeIntervalSince1970 * 1000
    else { return nil }
    return kept.token
  }
}
