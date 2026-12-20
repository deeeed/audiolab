export function getMoonshineIntentFiles(variant: string): string[] {
    if (variant === 'q4' || variant === 'q8' || variant === 'quantized') {
        const name = variant === 'q4' ? 'model_q4' : 'model_quantized'
        return [`${name}.ort`, 'tokenizer.bin']
    }
    throw new Error(`Unsupported Moonshine intent model variant: ${variant}`)
}
