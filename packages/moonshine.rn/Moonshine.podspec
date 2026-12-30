require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))

Pod::Spec.new do |s|
  xcframework_dir = 'prebuilt/ios/Moonshine.xcframework'
  # Lets the build skip the installer, which needs node, when the pinned archive or a matching local build is in place.
  artifact_sha256 = package['moonshineArtifacts']['ios']['xcframeworkSha256']
  local_build = "local-#{package['moonshineBuild']}"
  installed_marker = "#{xcframework_dir}/.installed-artifact"

  s.name         = 'Moonshine'
  s.version      = package['version']
  s.summary      = package['description']
  s.homepage     = 'https://github.com/deeeed/audiolab'
  s.license      = package['license']
  s.authors      = package['author']
  s.platforms    = { :ios => '16.4' }
  s.source       = { :git => 'https://github.com/deeeed/audiolab.git', :tag => s.version.to_s }
  s.source_files = 'ios/**/*.{h,m,mm}'
  s.preserve_paths = "#{xcframework_dir}/**"
  s.frameworks = 'CoreFoundation', 'Foundation'
  # The build phase below puts moonshine_core in this pod's products directory. Not vendored_libraries: CocoaPods
  # drops a library that is missing during `pod install`, and it does not run prepare_command again when only
  # node_modules was reinstalled.
  s.libraries = 'c++', 'moonshine_core'
  s.xcconfig = {
    'LIBRARY_SEARCH_PATHS' => '"$(PODS_CONFIGURATION_BUILD_DIR)/Moonshine"'
  }
  s.pod_target_xcconfig = {
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++20',
    'DEFINES_MODULE' => 'YES'
  }

  # Downloads during `pod install`. The build phase below does it when this did not run.
  s.prepare_command = 'bash scripts/ensure-ios-artifacts.sh'

  script_phase = {
    :name => 'Select Moonshine iOS Slice',
    :script => <<-CMD,
      # Keep this block POSIX-shell compatible. There are no pipelines below;
      # if a future edit adds one, handle failures explicitly or invoke bash with pipefail.
      set -eu
      XCFRAMEWORK_DIR="${PODS_TARGET_SRCROOT}/#{xcframework_dir}"
      LIBRARY="${PODS_CONFIGURATION_BUILD_DIR}/Moonshine/libmoonshine_core.a"

      case "$PLATFORM_NAME" in
        *simulator*) SELECTED_SLICE="$XCFRAMEWORK_DIR/ios-arm64_x86_64-simulator" ;;
        *) SELECTED_SLICE="$XCFRAMEWORK_DIR/ios-arm64" ;;
      esac

      INSTALLED_ID="$(cat "${PODS_TARGET_SRCROOT}/#{installed_marker}" 2>/dev/null || true)"
      [ -f "$SELECTED_SLICE/libmoonshine.a" ] || INSTALLED_ID=""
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

      if [ ! -f "$SELECTED_SLICE/libmoonshine.a" ]; then
        echo "Moonshine iOS static library missing: $SELECTED_SLICE/libmoonshine.a" >&2
        exit 1
      fi

      # Copy only on change, so a no-op build does not relink the app.
      mkdir -p "$(dirname "$LIBRARY")"
      if ! cmp -s "$SELECTED_SLICE/libmoonshine.a" "$LIBRARY"; then
        cp "$SELECTED_SLICE/libmoonshine.a" "$LIBRARY"
      fi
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
    script_phase[:output_files] = ['$(PODS_CONFIGURATION_BUILD_DIR)/Moonshine/libmoonshine_core.a']
  end
  s.script_phase = script_phase

  s.dependency 'React-Core'
end
