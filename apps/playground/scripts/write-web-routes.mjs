// GitHub Pages answers /stt-benchmark with stt-benchmark.html. Without that file it serves the 404 page of the whole
// site, which opens the playground home screen. So each screen gets a copy of the app's index.html.
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs'
import path from 'node:path'

const app = path.join(import.meta.dirname, '..')
const dist = path.join(app, 'dist')

const routes = readdirSync(path.join(app, 'src/app'), { recursive: true })
    .filter((file) => file.endsWith('.tsx') && !/(^|\/)[_+]|\[/.test(file))
    .map((file) => file.replace(/\.tsx$/, '').replace(/\([^/]*\)\//g, '').replace(/\/index$/, ''))
    .filter((route) => route !== 'index')

for (const route of routes) {
    const page = path.join(dist, `${route}.html`)
    mkdirSync(path.dirname(page), { recursive: true })
    copyFileSync(path.join(dist, 'index.html'), page)
}
console.log(`Wrote ${routes.length} route pages: ${routes.sort().join(', ')}`)
