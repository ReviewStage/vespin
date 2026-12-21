Pod::Spec.new do |s|
  s.name           = 'VespinNativeInteractions'
  s.version        = '0.1.0'
  s.summary        = "The focus ring, bar subtitle, drag, drop, row menu, and replay mask modifiers Vespin's screens hand @expo/ui, and a chip's context menu view"
  s.license        = 'UNLICENSED'
  s.author         = 'Vespin'
  s.homepage       = 'https://vespin.dev'
  s.platforms      = { :ios => '26.0' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.dependency 'ExpoUI'
  s.frameworks = 'GameController', 'AVKit'

  s.source_files = '*.swift'
  spm_dependency(s,
    url: 'https://github.com/PostHog/posthog-ios.git',
    requirement: { kind: 'upToNextMinorVersion', minimumVersion: '4.2.2' },
    products: ['PostHog']
  )
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
