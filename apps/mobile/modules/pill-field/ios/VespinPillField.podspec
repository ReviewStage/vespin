Pod::Spec.new do |s|
  s.name           = 'VespinPillField'
  s.version        = '0.1.0'
  s.summary        = "A growing text field on TextKit 2 whose mentions and files' markers stand as pills, each written back as the Markdown it was handed"
  s.license        = 'UNLICENSED'
  s.author         = 'Vespin'
  s.homepage       = 'https://vespin.dev'
  s.platforms      = { :ios => '26.0' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.dependency 'VespinPlaybackAudio'
  s.dependency 'SDWebImage', '~> 5.21.0'
  s.frameworks = 'AVFoundation'

  s.source_files = '*.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
