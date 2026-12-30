import fs from 'node:fs/promises'
import path from 'node:path'

import type { LoadContext, Plugin } from '@docusaurus/types'

import type { SttReceipt } from '../src/components/SttBenchmark/types'

/** Reads the receipts at build time, so no figure on the page is typed by hand. */
export default function sttBenchmark(context: LoadContext): Plugin<SttReceipt[]> {
  const folder = path.resolve(context.siteDir, '../benchmarks/stt/results')
  return {
    name: 'stt-benchmark',
    getPathsToWatch: () => [`${folder}/*.json`],
    async loadContent() {
      const names = (await fs.readdir(folder)).filter((name) => name.endsWith('.json')).sort()
      return Promise.all(
        names.map(async (name) => {
          // The transcripts stay in the file. They would triple the size of the page.
          const { file, live, ...receipt } = JSON.parse(await fs.readFile(path.join(folder, name), 'utf8'))
          if (receipt.schema_version !== 'stt-receipt-v1' || !receipt.gate?.passed) {
            throw new Error(`${name} is not a receipt that passed the sanity gate`)
          }
          const silent = new Set(file.clips.filter((clip: { text: string }) => !clip.text.trim()).map((clip: { id: string }) => clip.id))
          const known_empty = receipt.known_empty.filter(({ clip }: { clip: string }) => silent.has(clip))
          return { ...receipt, known_empty, file_name: name } as SttReceipt
        }),
      )
    },
    contentLoaded({ content, actions }) {
      actions.setGlobalData(content)
    },
  }
}
