import assert from 'node:assert/strict'
import test from 'node:test'

import { normalizeMoonshineWebModelArch } from '../../../../packages/moonshine.rn/src/web/config'

// Metro bundles the sample audio; Node only needs a stand-in for its module id.
require.extensions['.wav'] = (module) => {
    module.exports = 0
}
const { getAsrBenchmarkModel, getAsrBenchmarkModels } =
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('./asrBenchmarkModels') as typeof import('./asrBenchmarkModels')

test('web rows name the Moonshine model that the web runtime loads', () => {
    const models = getAsrBenchmarkModels('web')
    assert.deepEqual(
        models.map((model) => model.id),
        ['moonshine-tiny-web', 'moonshine-base-web'],
    )
    for (const model of models) {
        assert.ok(model.moonshine)
        const loaded = normalizeMoonshineWebModelArch(model.moonshine.modelArch)
        assert.equal(model.moonshine.modelArch, loaded)
        assert.equal(model.id, `moonshine-${loaded}-web`)
        assert.match(model.name, new RegExp(loaded, 'i'))
        assert.doesNotMatch(model.name, /small|medium|streaming/i)
    }
})

test('native rows keep the small and medium streaming models', () => {
    for (const platform of ['ios', 'android']) {
        const moonshine = getAsrBenchmarkModels(platform).filter(
            (model) => model.engine === 'moonshine',
        )
        assert.deepEqual(
            moonshine.map((model) => [model.id, model.moonshine?.modelArch]),
            [
                ['moonshine-small-streaming-en', 'small-streaming'],
                ['moonshine-medium-streaming-en', 'medium-streaming'],
            ],
        )
    }
})

test('every listed model can be looked up by its id', () => {
    for (const model of [...getAsrBenchmarkModels('ios'), ...getAsrBenchmarkModels('web')]) {
        assert.equal(getAsrBenchmarkModel(model.id), model)
    }
})
