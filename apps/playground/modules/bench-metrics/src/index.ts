import { requireOptionalNativeModule } from 'expo-modules-core'

export interface BenchReading {
    /** `phys_footprint` on iOS, `total_pss` on Android */
    memoryMetric: string
    memoryBytes: number
    thermal: string
    batteryPercent: number | null
    charging: boolean | null
    batteryCelsius: number | null
    soc: string | null
    cpuCount: number
}

interface BenchMetricsModule {
    read(): Promise<BenchReading>
    startPeak(): Promise<void>
    /** Highest memory since `startPeak`, in bytes */
    stopPeak(): Promise<number>
}

/** Null on web, which has no such readings. */
export const BenchMetrics = requireOptionalNativeModule<BenchMetricsModule>('BenchMetrics')
