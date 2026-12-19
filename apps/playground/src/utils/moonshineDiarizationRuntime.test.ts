import assert from 'node:assert/strict'
import test from 'node:test'
import { supportsExternalMoonshineDiarizationModels } from './moonshineDiarizationRuntime'

test('external Moonshine diarization models are used on Android and iOS', () => {
    assert.equal(supportsExternalMoonshineDiarizationModels('android'), true)
    assert.equal(supportsExternalMoonshineDiarizationModels('ios'), true)
    assert.equal(supportsExternalMoonshineDiarizationModels('web'), false)
})
