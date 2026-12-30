export interface SttScores {
  clip_count: number
  reference_words: number
  wer_percent: number
  wer_ci95_percent: [number, number]
  cer_percent: number
  raw_wer_percent: number | null
  punctuation_f1: number | null
}

export interface SttSpeed {
  rtfx: number
  median_first_text_ms: number | null
}

interface SttReading {
  thermal: string | null
  battery: { level_percent: number | null; charging: boolean | null; celsius?: number | null }
}

/** A file of benchmarks/stt/results without its transcripts. */
export interface SttReceipt {
  file_name: string
  created_at: string
  engine: {
    id: string
    name: string
    family: string
    package: string
    /** How the engine cuts the audio: default-VAD, built-in VAD or whole-clip. */
    segmentation: string
    package_version: string
    runtime: string
    accelerator: string
    threads: number | null
    fresh_instance_per_clip: boolean
    options: { vad_threshold: number; vad_max_segment_s: number } | null
  }
  model: { name: string; quantization: string; languages: string[]; bytes: number }
  binary: { bytes: number; what: string } | null
  device: { tier: 'phone' | 'desktop' | 'browser'; slug: string; name: string; soc: string | null; os: string; os_version: string }
  build: { commit: string }
  conditions: { cooldown_s: number; load_avg_1m: number | null; cpu_count: number | null; before: SttReading; after: SttReading }
  cold_load_ms: number
  memory: { metric: string | null; file_peak_mib: number | null; live_peak_mib: number | null }
  reference: { wer_percent: number; kind: string; source: string; url: string }
  training_overlap: { status: string; evidence: string }
  /** Clips this run left empty, which engines.json lists as known. */
  known_empty: { clip: string; text: string; note: string }[]
  scores: { file: SttScores; live: SttScores | null }
  speed: { publishable: boolean; file: SttSpeed; live: SttSpeed | null }
}
