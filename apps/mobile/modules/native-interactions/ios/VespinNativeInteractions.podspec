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
  s.dependency 'React-RCTFabric'
  s.dependency 'posthog-react-native-plugin'
  s.frameworks = 'GameController', 'AVKit'

  s.source_files = '*.{h,swift,mm}'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++20'
  }

  install_modules_dependencies(s)
end
