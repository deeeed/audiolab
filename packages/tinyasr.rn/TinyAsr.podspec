require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))

Pod::Spec.new do |s|
  current_ios_dir = 'prebuilt/ios/current'
  xcframework_dir = 'prebuilt/ios/TinyAsr.xcframework'
  simulator_slice = "#{xcframework_dir}/ios-arm64-simulator"
  device_slice = "#{xcframework_dir}/ios-arm64"
  # Lets the build skip the installer, which needs node, when the pinned archive or a matching local build is in place.
  artifact_sha256 = package['tinyasrArtifacts']['ios']['xcframeworkSha256']
  local_build = "local-#{package['tinyasrBuild']}"
  installed_marker = "#{xcframework_dir}/.installed-artifact"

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
  s.preserve_paths = [
    "#{xcframework_dir}/**",
    "#{current_ios_dir}/**"
  ]
  s.vendored_libraries = "#{current_ios_dir}/libtinyasr_core.a"
  s.frameworks = 'CoreFoundation', 'Foundation'
  s.libraries = 'c++', 'z'
  s.xcconfig = {
    'LIBRARY_SEARCH_PATHS' => '"$(PODS_TARGET_SRCROOT)/prebuilt/ios/current"'
  }
  # TinyAsr.xcframework has no Intel simulator slice.
  excluded_archs = { 'EXCLUDED_ARCHS[sdk=iphonesimulator*]' => 'x86_64' }
  s.user_target_xcconfig = excluded_archs
  s.pod_target_xcconfig = excluded_archs.merge(
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++20',
    'DEFINES_MODULE' => 'YES',
    'HEADER_SEARCH_PATHS' => '"$(PODS_TARGET_SRCROOT)/cpp" "$(PODS_TARGET_SRCROOT)/cpp/include"'
  )

  s.prepare_command = <<-CMD
    # Keep this block POSIX-shell compatible. There are no pipelines below;
    # if a future edit adds one, handle failures explicitly or invoke bash with pipefail.
    set -eu
    PACKAGE_ROOT="${PODS_TARGET_SRCROOT:-$(pwd)}"
    CURRENT_DIR="$PACKAGE_ROOT/#{current_ios_dir}"
    DEFAULT_SLICE="$PACKAGE_ROOT/#{simulator_slice}"
    FALLBACK_SLICE="$PACKAGE_ROOT/#{device_slice}"
    INSTALLER_SCRIPT="$PACKAGE_ROOT/scripts/ensure-ios-artifacts.sh"

    bash "$INSTALLER_SCRIPT"

    mkdir -p "$CURRENT_DIR"
    if [ -f "$DEFAULT_SLICE/libtinyasr.a" ]; then
      rsync -a --delete --exclude 'libtinyasr.a' "$DEFAULT_SLICE/" "$CURRENT_DIR/"
      cp "$DEFAULT_SLICE/libtinyasr.a" "$CURRENT_DIR/libtinyasr_core.a"
      rm -f "$CURRENT_DIR/libtinyasr.a"
    elif [ -f "$FALLBACK_SLICE/libtinyasr.a" ]; then
      rsync -a --delete --exclude 'libtinyasr.a' "$FALLBACK_SLICE/" "$CURRENT_DIR/"
      cp "$FALLBACK_SLICE/libtinyasr.a" "$CURRENT_DIR/libtinyasr_core.a"
      rm -f "$CURRENT_DIR/libtinyasr.a"
    else
      echo "TinyASR iOS slices not found under $PACKAGE_ROOT/#{xcframework_dir}" >&2
      exit 1
    fi
  CMD

  script_phase = {
    :name => 'Select TinyASR iOS Slice',
    :script => <<-CMD,
      # Keep this block POSIX-shell compatible. There are no pipelines below;
      # if a future edit adds one, handle failures explicitly or invoke bash with pipefail.
      set -eu
      XCFRAMEWORK_DIR="${PODS_TARGET_SRCROOT}/#{xcframework_dir}"
      CURRENT_DIR="${PODS_TARGET_SRCROOT}/#{current_ios_dir}"

      case "$PLATFORM_NAME" in
        *simulator*) SELECTED_SLICE="$XCFRAMEWORK_DIR/ios-arm64-simulator" ;;
        *) SELECTED_SLICE="$XCFRAMEWORK_DIR/ios-arm64" ;;
      esac

      INSTALLED_ID="$(cat "${PODS_TARGET_SRCROOT}/#{installed_marker}" 2>/dev/null || true)"
      [ -f "$SELECTED_SLICE/libtinyasr.a" ] || INSTALLED_ID=""
      case "$INSTALLED_ID" in
        "#{artifact_sha256}"|"#{local_build}"|"#{local_build}"-*) ;;
        *) bash "${PODS_TARGET_SRCROOT}/scripts/ensure-ios-artifacts.sh" ;;
      esac

      if [ ! -f "$SELECTED_SLICE/libtinyasr.a" ]; then
        echo "TinyASR iOS static library missing: $SELECTED_SLICE/libtinyasr.a" >&2
        exit 1
      fi

      mkdir -p "$CURRENT_DIR"
      rsync -a --delete --exclude 'libtinyasr.a' --exclude 'libtinyasr_core.a' "$SELECTED_SLICE/" "$CURRENT_DIR/"
      # Copy only on change, so a no-op build does not relink the app.
      if ! cmp -s "$SELECTED_SLICE/libtinyasr.a" "$CURRENT_DIR/libtinyasr_core.a"; then
        cp "$SELECTED_SLICE/libtinyasr.a" "$CURRENT_DIR/libtinyasr_core.a"
      fi
      rm -f "$CURRENT_DIR/libtinyasr.a"
    CMD
    :execution_position => :before_compile,
    :output_files => [
      "${PODS_TARGET_SRCROOT}/prebuilt/ios/current/libtinyasr_core.a",
      "${PODS_TARGET_SRCROOT}/prebuilt/ios/current/Headers/tinyasr.h",
      "${PODS_TARGET_SRCROOT}/prebuilt/ios/current/Headers/module.modulemap"
    ]
  }
  # The selected slice is not a declared input (it may not be downloaded yet), so
  # Xcode would skip this phase once the outputs exist and keep linking a stale
  # library after an xcframework update or a simulator/device switch. Always run it.
  # :always_out_of_date is only available in CocoaPods 1.13.0 and later.
  if Gem::Version.new(Pod::VERSION) >= Gem::Version.new('1.13.0')
    script_phase[:always_out_of_date] = '1'
  end
  s.script_phase = script_phase

  install_modules_dependencies(s)
end
