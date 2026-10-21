Pod::Spec.new do |s|
  s.name           = 'ApplePlaceCard'
  s.version        = '1.0.0'
  s.summary        = "Apple Maps' place card for a place in Pinky"
  s.description    = "Finds a place in Apple Maps by name and spot, and shows Apple's own place card (iOS 18+)."
  s.author         = 'Pinky'
  s.homepage       = 'https://pinky.expo.app'
  s.license        = 'MIT'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = "**/*.{h,m,swift}"
end
