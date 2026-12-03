# VespinTextStorageObservers.podspec -- the app's removal of a freed text storage's observers (`TextStorageObservers.m`), which Expo's autolinking finds under `modules/` and builds into the app.
Pod::Spec.new do |s|
  s.name           = 'VespinTextStorageObservers'
  s.version        = '0.1.0'
  s.summary        = "Each block observer of a text storage's edits removed as the storage is freed, so React Native's text measure never waits on a freed search field's"
  s.license        = 'UNLICENSED'
  s.author         = 'Vespin'
  s.homepage       = 'https://vespin.dev'
  s.platforms      = { :ios => '26.0' }
  s.source         = { git: '' }
  s.static_framework = true

  s.frameworks = 'UIKit'

  s.source_files = '*.m'
  s.requires_arc = true
end
