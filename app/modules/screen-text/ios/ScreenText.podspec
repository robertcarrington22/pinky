Pod::Spec.new do |s|
  s.name           = 'ScreenText'
  s.version        = '1.0.0'
  s.summary        = 'Reads the text in a screen recording, on the phone'
  s.description    = "Samples a video's frames and reads each with Apple's text recognition (Vision). Used by Import from Beli."
  s.author         = 'Pinky'
  s.homepage       = 'https://pinky.expo.app'
  s.license        = 'MIT'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'Vision', 'AVFoundation'

  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = "**/*.{h,m,swift}"
end
