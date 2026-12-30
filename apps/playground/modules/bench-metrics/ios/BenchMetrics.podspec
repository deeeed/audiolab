Pod::Spec.new do |s|
  s.name           = 'BenchMetrics'
  s.version        = '1.0.0'
  s.summary        = 'Memory, thermal and battery readings for the STT benchmark screen'
  s.author         = 'Arthur Breton'
  s.homepage       = 'https://github.com/deeeed/audiolab'
  s.license        = 'MIT'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.swift'
end
