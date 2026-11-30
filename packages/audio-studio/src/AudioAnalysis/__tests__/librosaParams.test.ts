import fs from 'fs'
import path from 'path'

import {
    buildLibrosaParams,
    LIBROSA_FEATURES,
    LIBROSA_PARAMS,
    shapeFeature,
} from '../librosaParams'

const header = fs.readFileSync(
    path.join(__dirname, '../../../cpp/LibrosaFeaturesBridge.h'),
    'utf8'
)

function enumNames(prefix: string): string[] {
    return Array.from(header.matchAll(new RegExp(`\\b${prefix}_(\\w+)`, 'g')))
        .map((m) => m[1])
        .filter((name, i, all) => name !== 'COUNT' && all.indexOf(name) === i)
}

describe('librosa params', () => {
    it('mirrors the C LibrosaParam enum order', () => {
        expect(enumNames('LIBROSA_PARAM')).toEqual([...LIBROSA_PARAMS])
    })

    it('mirrors the C LibrosaFeature enum order', () => {
        const toCamel = (s: string) =>
            s.toLowerCase().replace(/_(\w)/g, (_, c: string) => c.toUpperCase())
        expect(enumNames('LIBROSA_FEATURE').map(toCamel)).toEqual([
            ...LIBROSA_FEATURES,
        ])
    })

    it('applies librosa defaults and skips omitted features', () => {
        const p = buildLibrosaParams({ features: { mfcc: {} } })
        const get = (name: (typeof LIBROSA_PARAMS)[number]) =>
            p[LIBROSA_PARAMS.indexOf(name)]
        expect(p).toHaveLength(LIBROSA_PARAMS.length)
        expect(get('N_FFT')).toBe(2048)
        expect(get('HOP_LENGTH')).toBe(512)
        expect(get('WIN_LENGTH')).toBe(2048)
        expect(get('AGGREGATE_MEAN')).toBe(1)
        expect(get('MFCC_N_MFCC')).toBe(20)
        expect(get('MEL_N_MELS')).toBe(0)
        expect(get('TONNETZ')).toBe(0)
    })

    it('shapes per-frame values as [frame][bin]', () => {
        const raw = { numFrames: 2, numBins: 3, values: [1, 2, 3, 4, 5, 6] }
        expect(shapeFeature(raw, 'none')).toEqual([
            [1, 2, 3],
            [4, 5, 6],
        ])
        expect(
            shapeFeature({ ...raw, numFrames: 1, values: [1, 2, 3] }, 'mean')
        ).toEqual([1, 2, 3])
    })
})
