Pod::Spec.new do |s|
  s.name           = 'VespinInlineCode'
  s.version        = '0.1.0'
  s.summary        = "Inline code's fill in React Native's text, drawn as a rounded shape around its words rather than a square one around its line"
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
