require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))

Pod::Spec.new do |s|
  xcframework_dir = 'prebuilt/ios/TinyAsr.xcframework'
  # Lets the build skip the installer, which needs node, when the pinned archive or a matching local build is in place.
  artifact_sha256 = package['tinyasrArtifacts']['ios']['xcframeworkSha256']
  local_build = "local-#{package['tinyasrBuild']}"
  # The products directory of this pod: separate for each configuration and platform.
  library_dir = '$(PODS_CONFIGURATION_BUILD_DIR)/TinyAsr'

  s.name         = 'TinyAsr'
  s.version      = package['version']
  s.summary      = package['description']
  s.homepage     = 'https://github.com/deeeed/audiolab'
  s.license      = package['license']
  s.authors      = package['author']
  s.platforms    = { :ios => '16.4' }
  s.source       = { :git => 'https://github.com/deeeed/audiolab.git', :tag => s.version.to_s }
  s.source_files = 'ios/**/*.{h,mm}', 'cpp/**/*.{h,cpp}'
  # The C++ headers stay out of the umbrella header, which Swift and Objective-C import.
  s.private_header_files = 'ios/**/*.h', 'cpp/**/*.h'
  s.preserve_paths = "#{xcframework_dir}/**"
  s.frameworks = 'CoreFoundation', 'Foundation'
  s.libraries = 'c++', 'z'
  # Not vendored_libraries: CocoaPods drops a library that is missing during `pod install`, and it does not run
  # prepare_command again when only node_modules was reinstalled.
  s.xcconfig = {
    'LIBRARY_SEARCH_PATHS' => "\"#{library_dir}\"",
    'OTHER_LDFLAGS' => '-ltinyasr_core'
  }
  # TinyAsr.xcframework has no Intel simulator slice.
  excluded_archs = { 'EXCLUDED_ARCHS[sdk=iphonesimulator*]' => 'x86_64' }
  s.user_target_xcconfig = excluded_archs
  s.pod_target_xcconfig = excluded_archs.merge(
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++20',
    'DEFINES_MODULE' => 'YES',
    'HEADER_SEARCH_PATHS' => '"$(PODS_TARGET_SRCROOT)/cpp" "$(PODS_TARGET_SRCROOT)/cpp/include"'
  )

  # Downloads during `pod install`. The build phase below does it when this did not run.
  s.prepare_command = 'bash scripts/ensure-ios-artifacts.sh'

  script_phase = {
    :name => 'Select TinyASR iOS Slice',
    :script => <<-CMD,
      # Keep this block POSIX-shell compatible, without pipelines.
      set -eu
      XCFRAMEWORK_DIR="${PODS_TARGET_SRCROOT}/#{xcframework_dir}"
      LIBRARY="${PODS_CONFIGURATION_BUILD_DIR}/TinyAsr/libtinyasr_core.a"

      case "$PLATFORM_NAME" in
        *simulator*) SELECTED="$XCFRAMEWORK_DIR/ios-arm64-simulator/libtinyasr.a" ;;
        *) SELECTED="$XCFRAMEWORK_DIR/ios-arm64/libtinyasr.a" ;;
      esac

      INSTALLED_ID="$(cat "$XCFRAMEWORK_DIR/.installed-artifact" 2>/dev/null || true)"
      [ -f "$SELECTED" ] || INSTALLED_ID=""
      case "$INSTALLED_ID" in
        "#{artifact_sha256}"|"#{local_build}"|"#{local_build}"-*) ;;
        *)
          # Xcode does not have the shell's PATH. React Native apps name node in these files.
          set +eu
          for env_file in "$PODS_ROOT/../.xcode.env" "$PODS_ROOT/../.xcode.env.local"; do
            if [ -f "$env_file" ]; then . "$env_file"; fi
          done
          set -eu
          export NODE_BINARY="${NODE_BINARY:-node}"
          bash "${PODS_TARGET_SRCROOT}/scripts/ensure-ios-artifacts.sh"
          ;;
      esac

      # Copy only on change, so a no-op build does not relink the app.
      mkdir -p "$(dirname "$LIBRARY")"
      if ! cmp -s "$SELECTED" "$LIBRARY"; then cp "$SELECTED" "$LIBRARY"; fi
    CMD
    :execution_position => :before_compile
  }
  # The selected slice is not a declared input (it may not be downloaded yet), so
  # Xcode would skip this phase once the output exists and keep linking a stale
  # library after an xcframework update. Always run it.
  # :always_out_of_date is only available in CocoaPods 1.13.0 and later. Before
  # that, a phase without outputs always runs.
  if Gem::Version.new(Pod::VERSION) >= Gem::Version.new('1.13.0')
    script_phase[:always_out_of_date] = '1'
    script_phase[:output_files] = ['$(PODS_CONFIGURATION_BUILD_DIR)/TinyAsr/libtinyasr_core.a']
  end
  s.script_phase = script_phase

  install_modules_dependencies(s)
end
