/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict')
const test = require('node:test')
const withCustomGradleConfig = require('./withCustomGradleConfig.cjs')
/* eslint-enable @typescript-eslint/no-require-imports */

const ROOT_BUILD_GRADLE = `buildscript {
  dependencies {
    classpath('com.android.tools.build:gradle')
  }
}

allprojects {
  repositories {
    google()
  }
}

apply plugin: "expo-root-project"
apply plugin: "com.facebook.react.rootproject"
`

async function runMod(mod, modResults) {
    const config = withCustomGradleConfig({ name: 'test', slug: 'test' })
    const result = await config.mods.android[mod]({
        name: 'test',
        slug: 'test',
        modResults,
        modRequest: { platform: 'android', modName: mod },
    })
    return result.modResults
}

test('registers the native build limits before the root plugins, once', async () => {
    const first = await runMod('projectBuildGradle', { contents: ROOT_BUILD_GRADLE })
    const limits = first.contents.indexOf('native build limits')
    assert.ok(limits !== -1)
    assert.ok(limits < first.contents.indexOf('apply plugin: "expo-root-project"'))
    assert.match(first.contents, /maxParallelUsages = 2/)
    assert.match(first.contents, /-DCMAKE_JOB_POOLS=native_build=1/)
    assert.match(first.contents, /-DCMAKE_JOB_POOL_COMPILE=native_build/)
    assert.match(first.contents, /-DCMAKE_JOB_POOL_LINK=native_build/)
    assert.match(first.contents, /usesService\(nativeBuildLimit\)/)

    const second = await runMod('projectBuildGradle', { contents: first.contents })
    assert.equal(second.contents.split('native build limits').length, first.contents.split('native build limits').length)
})

test('fails loudly when there is no root plugin to place the limits before', async () => {
    await assert.rejects(
        runMod('projectBuildGradle', { contents: 'allprojects {\n}\n' }),
        /no root "apply plugin:" line/
    )
})

test('compiles Kotlin in the Gradle process', async () => {
    const properties = await runMod('gradleProperties', [
        { type: 'property', key: 'org.gradle.parallel', value: 'true' },
    ])
    const kotlin = properties.find((p) => p.key === 'kotlin.compiler.execution.strategy')
    assert.equal(kotlin?.value, 'in-process')
})
