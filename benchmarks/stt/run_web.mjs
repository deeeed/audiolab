#!/usr/bin/env node
/**
 * Runs the benchmark screen of a release web build in a clean headless Chrome.
 *
 *   node run_web.mjs --dist DIR --root ~/.cache/audiolab-stt-bench/data --out runs/chrome --python .venv/bin/python
 *       [--engine ID]... [--clips 200] [--cooldown 60] [--base-path /audiolab/playground]
 *
 * --dist is the output of `expo export -p web`. rerun.sh builds it.
 */
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { measureOthers, startedEngine } from './web_sampling.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const WebSocket = createRequire(path.join(here, '../../package.json'))('ws')
const { values: args } = parseArgs({
    options: {
        dist: { type: 'string' },
        root: { type: 'string' },
        out: { type: 'string' },
        python: { type: 'string', default: 'python3' },
        engine: { type: 'string', multiple: true },
        clips: { type: 'string', default: '200' },
        cooldown: { type: 'string', default: '60' },
        'base-path': { type: 'string', default: '/audiolab/playground' },
        chrome: { type: 'string', default: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' },
        'timeout-min': { type: 'string', default: '60' },
    },
})
for (const name of ['dist', 'root', 'out']) if (!args[name]) throw new Error(`--${name} is required`)

const engines = JSON.parse(readFileSync(path.join(here, 'engines.json'), 'utf8')).engines
const web = engines.filter((engine) => engine.platforms.includes('web')).map((engine) => engine.id)
const wanted = args.engine ?? web
for (const id of wanted) if (!web.includes(id)) throw new Error(`${id} does not run on web`)

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.css': 'text/css' }
const dist = path.resolve(args.dist)
// Only files found here are served, so no request can reach another folder.
const pages = new Map(
    readdirSync(dist, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.join(entry.parentPath, entry.name))
        .map((file) => [`/${path.relative(dist, file).split(path.sep).join('/')}`, file]),
)
const site = http.createServer((request, response) => {
    const name = decodeURIComponent(new URL(request.url, 'http://localhost').pathname).replace(args['base-path'], '')
    const file = pages.get(name) ?? pages.get('/index.html')
    response.setHeader('Content-Type', TYPES[path.extname(file)] ?? 'application/octet-stream')
    response.end(readFileSync(file))
})
await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve))

const collector = spawn(args.python, ['-u', path.join(here, 'stt.py'), 'serve', '--root', args.root, '--out', args.out, '--port', '0'], {
    stdio: ['ignore', 'pipe', 'inherit'],
})
const loads = new Map()
const others = new Map()
/** CPU seconds used so far: by every program, and by Chrome alone. */
function cpuSeconds() {
    const all = os.cpus().reduce((sum, { times }) => sum + times.user + times.sys + times.nice, 0) / 1000
    const rows = execFileSync('/bin/ps', ['-Ao', 'pid=,ppid=,time='], { encoding: 'utf8' }).trim().split('\n').map((row) => row.trim().split(/\s+/))
    const own = new Set([String(chrome.pid)])
    for (let size = 0; size !== own.size; ) {
        size = own.size
        for (const [pid, parent] of rows) if (own.has(parent)) own.add(pid)
    }
    const seconds = (time) => time.split(':').reduce((sum, part) => sum * 60 + Number(part), 0)
    return { all, own: rows.reduce((sum, [pid, , time]) => sum + (own.has(pid) ? seconds(time) : 0), 0) }
}
const profile = mkdtempSync(path.join(os.tmpdir(), 'stt-bench-chrome-'))
let chrome
const received = new Set()
const measuring = new Map()
let wake = () => {}
try {
    let announce
    const collectorUrl = new Promise((resolve, reject) => {
        announce = resolve
        collector.once('exit', (code) => reject(new Error(`stt.py serve stopped with ${code}`)))
    })
    collector.stdout.setEncoding('utf8').on('data', (text) => {
        for (const line of text.trim().split('\n')) {
            console.log(line)
            if (line.startsWith('http://')) announce(line.trim())
            if (line.startsWith('received ')) {
                received.add(line.slice(9).trim())
                wake()
            }
        }
    })
    const collect = await collectorUrl

    chrome = spawn(args.chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--disable-background-timer-throttling', '--window-size=1280,900', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
    const browserUrl = await new Promise((resolve, reject) => {
        let log = ''
        chrome.stderr.setEncoding('utf8').on('data', (text) => {
            log += text
            const match = /DevTools listening on (ws:\S+)/.exec(log)
            if (match) resolve(match[1])
        })
        chrome.once('exit', () => reject(new Error(`Chrome stopped: ${log.slice(-500)}`)))
    })
    const targets = await (await fetch(`http://${new URL(browserUrl).host}/json`)).json()
    const socket = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl)
    await new Promise((resolve) => socket.once('open', resolve))
    let nextId = 1
    const waiting = new Map()
    const send = (method, params = {}) =>
        new Promise((resolve) => {
            waiting.set(nextId, resolve)
            socket.send(JSON.stringify({ id: nextId++, method, params }))
        })
    socket.on('message', (data) => {
        const message = JSON.parse(data)
        waiting.get(message.id)?.(message.result)
        const started = startedEngine(message)
        if (started) {
            measuring.set(started, measureOthers(cpuSeconds))
            console.log(`${started}: cooldown over, measuring other programs`)
        }
        if (message.method === 'Runtime.exceptionThrown') console.error('page exception:', message.params.exceptionDetails.exception?.description?.slice(0, 400))
        if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') console.error('page error:', message.params.args.map((arg) => arg.value ?? arg.description).join(' ').slice(0, 400))
    })
    await send('Runtime.enable')
    const text = async () => (await send('Runtime.evaluate', { expression: 'document.body.innerText', returnByValue: true }))?.result?.value ?? ''
    // Every engine gets a fresh page. In a shared one, the later engines skip part of their load.
    for (const id of wanted) {
        await send('Page.navigate', { url: 'about:blank' })
        loads.set(id, Number(os.loadavg()[0].toFixed(2)))
        console.log(`${id}: load ${loads.get(id)}`)
        const query = new URLSearchParams({ autorun: '1', engines: id, clips: args.clips, live: '1', cooldown: args.cooldown, clipsUrl: `${collect}/clips`, collect })
        await send('Page.navigate', { url: `http://127.0.0.1:${site.address().port}${args['base-path']}/stt-benchmark?${query}` })
        const deadline = Date.now() + Number(args['timeout-min']) * 60_000
        while (!received.has(id)) {
            await new Promise((resolve) => {
                const timer = setTimeout(resolve, 5000)
                wake = () => {
                    clearTimeout(timer)
                    resolve()
                }
            })
            if (received.has(id)) break
            const page = await text()
            if (/Benchmark failed/.test(page) || Date.now() > deadline) throw new Error(`The run stopped:\n${page.slice(0, 1500)}`)
            if (!received.has(id) && /Export JSON/.test(page) && !/Cancel/.test(page)) throw new Error(`${id} failed:\n${page.slice(0, 2500)}`)
        }
        if (!measuring.has(id)) throw new Error(`${id} never said that its cooldown was over. Rebuild --dist from this commit.`)
        others.set(id, measuring.get(id)())
        console.log(`${id}: other programs used ${others.get(id)} cores`)
    }
    socket.close()

    // A page cannot see the computer it runs on.
    const chip = os.cpus()[0].model
    for (const id of wanted) {
        const file = path.join(args.out, `${id}.raw.json`)
        const raw = JSON.parse(readFileSync(file, 'utf8'))
        raw.device.soc = chip
        raw.device.name += `, ${chip}`
        raw.device.slug += `-${chip.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
        raw.conditions.load_avg_1m = loads.get(id)
        raw.conditions.other_cores = others.get(id)
        if (id.startsWith('tinyasr')) {
            const tinyAsr = JSON.parse(readFileSync(path.join(here, '../../packages/tinyasr.rn/package.json'), 'utf8')).version
            const wasm = await fetch(`https://cdn.jsdelivr.net/npm/@siteed/tinyasr.rn@${tinyAsr}/prebuilt/web/tinyasr-relaxed.wasm`)
            if (!wasm.ok) throw new Error(`No TinyASR WASM on the CDN: ${wasm.status}`)
            const wasmBytes = (await wasm.arrayBuffer()).byteLength
            raw.binary = { bytes: wasmBytes, what: 'tinyasr-relaxed.wasm, not compressed' }
        }
        writeFileSync(file, JSON.stringify(raw, null, 1) + '\n')
    }
} finally {
    collector.removeAllListeners('exit')
    collector.kill()
    site.close()
    if (chrome) {
        chrome.removeAllListeners('exit')
        await new Promise((resolve) => {
            chrome.once('exit', resolve)
            chrome.kill()
        })
    }
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
}
