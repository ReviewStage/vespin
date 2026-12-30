
// ---- harness ----
@MainActor func hlog(_ s: String) {
  let line = String(format: "%.3f ", CACurrentMediaTime()) + s + "\n"
  let url = URL.documentsDirectory.appending(path: "scrub.log")
  if let h = try? FileHandle(forWritingTo: url) { h.seekToEndOfFile(); h.write(Data(line.utf8)); try? h.close() }
  else { try? Data(line.utf8).write(to: url) }
}
@MainActor func firstView<T: UIView>(_ t: T.Type, _ v: UIView, _ ok: (T) -> Bool = { _ in true }) -> T? {
  if let x = v as? T, ok(x) { return x }
  for s in v.subviews { if let f = firstView(t, s, ok) { return f } }
  return nil
}
@main final class HarnessApp: UIResponder, UIApplicationDelegate {
  func application(_ a: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
    let c = UISceneConfiguration(name: nil, sessionRole: session.role)
    c.delegateClass = HarnessScene.self
    return c
  }
}
final class HarnessScene: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?
  var timer: Timer?
  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
    guard let scene = scene as? UIWindowScene else { return }
    let w = UIWindow(windowScene: scene); window = w
    w.rootViewController = UIViewController(); w.makeKeyAndVisible()
    let src = UserDefaults.standard.string(forKey: "url").flatMap(URL.init(string:)) ?? Bundle.main.url(forResource: "test", withExtension: "mp4")!
    let e = PictureEntry(kind: .video, headers: [:], source: src, place: .zero, title: "Test", subtitle: nil, caption: nil, mark: nil, first: nil)
    let v = PictureViewerController(entries: [e], index: 0)
    v.modalPresentationStyle = .overFullScreen
    DispatchQueue.main.async { w.rootViewController!.present(v, animated: false) { self.watch(v) } }
  }
  func watch(_ v: PictureViewerController) {
    let slider = firstView(UISlider.self, v.view)!
    let names: [(UIControl.Event, String)] = [(.touchDown, "touchDown"), (.valueChanged, "valueChanged"), (.touchUpInside, "touchUpInside"), (.touchUpOutside, "touchUpOutside"), (.touchCancel, "touchCancel")]
    for (e, n) in names {
      slider.addAction(UIAction { _ in hlog("EVENT \(n) value=\(slider.value) tracking=\(slider.isTracking)") }, for: e)
    }
    let play = firstView(UIButton.self, v.view) { $0.accessibilityIdentifier == "picture-viewer-play" }!
    let player = (v.shown as! VideoPage).player
    var stuck = 0
    hlog("READY")
    timer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { _ in MainActor.assumeIsolated {
      let frozen = play.accessibilityLabel == "Pause" && player.timeControlStatus == .paused && !slider.isTracking
      stuck = frozen ? stuck + 1 : 0
      hlog("STATE label=\(play.accessibilityLabel ?? "") status=\(player.timeControlStatus.rawValue) t=\(player.currentTime().seconds) slider=\(slider.value) tracking=\(slider.isTracking)\(stuck == 15 ? " FROZEN" : "")")
    } }
  }
}
