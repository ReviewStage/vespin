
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
    let src = UserDefaults.standard.string(forKey: "url").flatMap(URL.init(string:)) ?? Bundle.main.url(forResource: UserDefaults.standard.string(forKey: "file") ?? "test", withExtension: "mp4")!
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
    let rounds = UserDefaults.standard.integer(forKey: "soak")
    if rounds > 0 {
      let layer = playerLayers(under: v.view.layer).first!
      Task { await soak(rounds, slider: slider, play: play, player: player, layer: layer) }
      return
    }
    timer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { _ in MainActor.assumeIsolated {
      let frozen = play.accessibilityLabel == "Pause" && player.timeControlStatus == .paused && !slider.isTracking
      stuck = frozen ? stuck + 1 : 0
      hlog("STATE label=\(play.accessibilityLabel ?? "") status=\(player.timeControlStatus.rawValue) t=\(player.currentTime().seconds) slider=\(slider.value) tracking=\(slider.isTracking)\(stuck == 15 ? " FROZEN" : "")")
    } }
  }
}

/// A digest of the picture on screen, which is what a person sees freeze.
@MainActor func picture(_ layer: AVPlayerLayer) -> Int {
  guard let buffer = layer.displayedReadOnlyPixelBuffer() else { return 0 }
  return buffer.withUnsafeBuffer { pixels in
    CVPixelBufferLockBaseAddress(pixels, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(pixels, .readOnly) }
    let planar = CVPixelBufferIsPlanar(pixels)
    guard let base = planar ? CVPixelBufferGetBaseAddressOfPlane(pixels, 0) : CVPixelBufferGetBaseAddress(pixels) else { return 0 }
    let count = planar
      ? CVPixelBufferGetBytesPerRowOfPlane(pixels, 0) * CVPixelBufferGetHeightOfPlane(pixels, 0)
      : CVPixelBufferGetBytesPerRow(pixels) * CVPixelBufferGetHeight(pixels)
    var hash = 5381
    for at in stride(from: 0, to: count, by: 61) {
      hash = hash &* 33 &+ Int(base.load(fromByteOffset: at, as: UInt8.self))
    }
    return hash
  }
}

/// Replays the event order UIKit was logged sending: touchDown, valueChanged..., touchUp, one last valueChanged.
@MainActor func soak(_ rounds: Int, slider: UISlider, play: UIButton, player: AVPlayer, layer: AVPlayerLayer) async {
  var seed = SystemRandomNumberGenerator()
  func rest(_ ms: Int) async { try? await Task.sleep(for: .milliseconds(ms)) }
  while !slider.isEnabled || player.timeControlStatus != .playing { await rest(50) }
  let top = slider.maximumValue - 12
  var bad = 0, stuck = 0
  for round in 1...rounds {
    await rest(Int.random(in: 100...900, using: &seed))
    let holds = [0, 0, 20, 400].randomElement(using: &seed)!
    let grabs = Int.random(in: 0..<10, using: &seed) < 3 ? 2 : 1
    let restores = Bool.random(using: &seed)
    let steps = Int.random(in: 2...35, using: &seed)
    for grab in 1...grabs {
      slider.sendActions(for: .touchDown)
      let from = slider.value, to = Float.random(in: 1...top, using: &seed)
      for step in 1...steps {
        slider.value = from + (to - from) * Float(step) / Float(steps)
        slider.sendActions(for: .valueChanged)
        await rest(16)
      }
      await rest(holds)
      let lifted = slider.value
      slider.sendActions(for: .touchUpInside)
      let after = slider.value
      if restores { slider.value = lifted }
      slider.sendActions(for: .valueChanged)
      if grab < grabs { await rest(Int.random(in: 20...150, using: &seed)) }
      else { hlog("LIFT \(round) lifted=\(lifted) after=\(after) status=\(player.timeControlStatus.rawValue)") }
    }
    let start = CACurrentMediaTime(), clock = player.currentTime().seconds
    var seen = Set([picture(layer)]), clockAt = -1.0, pictureAt = -1.0
    while CACurrentMediaTime() - start < 4, clockAt < 0 || pictureAt < 0 {
      await rest(33)
      let now = CACurrentMediaTime() - start
      seen.insert(picture(layer))
      if clockAt < 0, player.timeControlStatus == .playing, abs(player.currentTime().seconds - clock) > 0.3 { clockAt = now }
      // The seek's own frame may land after the lift, so a moving picture is five of them.
      if pictureAt < 0, seen.count >= 5 { pictureAt = now }
    }
    let result = clockAt >= 0 && pictureAt >= 0 ? "OK" : "BAD"
    if result == "BAD" { bad += 1 }
    // A slow seek is over by the next round, so three in a row with the player paused is the freeze.
    stuck = result == "BAD" && player.timeControlStatus == .paused ? stuck + 1 : 0
    hlog(String(format: "SOAK %d %@ clock=%.2f picture=%.2f frames=%d hold=%d grabs=%d restores=%d steps=%d status=%d rate=%.1f label=%@", round, result, clockAt, pictureAt, seen.count, holds, grabs, restores ? 1 : 0, steps, player.timeControlStatus.rawValue, player.rate, play.accessibilityLabel ?? ""))
    if stuck == 3 {
      await probe(player, layer: layer)
      hlog("SOAK DONE rounds=\(round) bad=\(bad) FROZEN")
      return
    }
  }
  hlog("SOAK DONE rounds=\(rounds) bad=\(bad)")
}

/// Asks a frozen player what still works: its item, a fresh seek, then play().
@MainActor func probe(_ player: AVPlayer, layer: AVPlayerLayer) async {
  func rest(_ ms: Int) async { try? await Task.sleep(for: .milliseconds(ms)) }
  func say(_ what: String) {
    let item = player.currentItem
    hlog("PROBE \(what) t=\(player.currentTime().seconds) status=\(player.timeControlStatus.rawValue) rate=\(player.rate) item=\(item?.status.rawValue ?? -1) error=\(String(describing: item?.error)) empty=\(item?.isPlaybackBufferEmpty ?? false) keepUp=\(item?.isPlaybackLikelyToKeepUp ?? false) picture=\(picture(layer))")
  }
  say("frozen")
  player.seek(to: CMTime(seconds: 60, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero) { finished in
    Task { @MainActor in hlog("PROBE fresh seek done finished=\(finished)") }
  }
  await rest(3000)
  say("3s after a fresh seek")
  player.play()
  await rest(1000)
  say("1s after play")
  await rest(2000)
  say("3s after play")
}
