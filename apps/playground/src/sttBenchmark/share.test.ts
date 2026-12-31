import assert from 'node:assert/strict'
import { test } from 'node:test'

import { describeBrowser, SHARE_URL, shareText } from './share'

test('browsers and systems keep their own names', () => {
    const cases: [string, string, string][] = [
        ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36', 'Chrome 159', 'Mac OS X'],
        ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0', 'Edge 159', 'Windows'],
        ['Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36', 'Chrome 159', 'Android'],
        ['Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', 'Firefox 140', 'Linux'],
        ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1', 'Safari 18', 'iPhone'],
        ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/159.0.0.0 Mobile/15E148 Safari/604.1', 'Chrome 159', 'iPhone'],
        ['something else', 'Browser', 'unknown'],
    ]
    for (const [userAgent, name, os] of cases) {
        const browser = describeBrowser(userAgent)
        assert.deepEqual([browser.name, browser.os], [name, os])
    }
})

test('the shared text has the device, the clips, every engine and the link', () => {
    assert.equal(
        shareText('Chrome 159 on Mac OS X', 10, [
            { engineName: 'TinyASR', wordErrors: 0.0441, speed: 28.68 },
            { engineName: 'Parakeet TDT 110M', wordErrors: 0, speed: 11 },
        ]),
        `Speech-to-text benchmark, 10 clips, preview scoring
Chrome 159 on Mac OS X

TinyASR: 4.4% word errors, 28.7x real time
Parakeet TDT 110M: 0.0% word errors, 11.0x real time

${SHARE_URL}`,
    )
})
