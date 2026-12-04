import ExpoModulesCore

public final class ShareTokenModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ShareToken")

    Function("keep") { (token: String?, expiresAt: Double?) -> Bool in
      ShareToken.keep(token, expiresAt: expiresAt)
    }
  }
}
