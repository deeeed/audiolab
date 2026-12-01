import AVFoundation

// Pure decisions AudioStreamManager makes around interruptions and tap install, kept
// apart from it so the SwiftPM test package can compile them without ExpoModulesCore.

internal struct AutoResumePolicy {
    /// Auto-resume only when a system interruption caused the pause.
    /// User-initiated pauses must remain paused after the interruption ends.
    static func shouldAutoResume(
        autoResumeAfterInterruption: Bool,
        isRecording: Bool,
        isPaused: Bool,
        pausedBySystemInterruption: Bool
    ) -> Bool {
        return autoResumeAfterInterruption &&
            isRecording &&
            isPaused &&
            pausedBySystemInterruption
    }
}

internal struct InterruptionOptionsPolicy {
    static func options(from userInfo: [AnyHashable: Any]) -> AVAudioSession.InterruptionOptions {
        guard let optionsValue = userInfo[AVAudioSessionInterruptionOptionKey] as? UInt else {
            // Some background call-decline paths omit this key. Treat it as
            // "no explicit shouldResume hint" instead of skipping ended
            // handling entirely.
            return []
        }

        return AVAudioSession.InterruptionOptions(rawValue: optionsValue)
    }
}

internal struct AudioTapInstallPolicy {
    static func shouldInstallTap(
        channelCount: AVAudioChannelCount,
        sampleRate: Double
    ) -> Bool {
        channelCount > 0 && sampleRate > 0
    }
}
