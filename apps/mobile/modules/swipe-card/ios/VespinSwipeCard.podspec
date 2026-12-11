Pod::Spec.new do |s|
  s.name           = 'VespinSwipeCard'
  s.version        = '0.1.0'
  s.summary        = "Catch up's card: hosts React Native content and owns its horizontal swipe, tint, label, tilt, fly-off and spring natively"
  s.license        = 'UNLICENSED'
  s.author         = 'Vespin'
  s.homepage       = 'https://vespin.dev'
  s.platforms      = { :ios => '26.0' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '*.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
