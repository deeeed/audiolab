import Link from '@docusaurus/Link'
import { usePluginData } from '@docusaurus/useGlobalData'
import Heading from '@theme/Heading'
import React, { type ReactNode } from 'react'

import styles from './styles.module.css'
import type { SttReceipt } from './types'

const REPO = 'https://github.com/deeeed/audiolab'
const TIERS = [
  { tier: 'phone', title: 'Phones' },
  { tier: 'desktop', title: 'Computers' },
  { tier: 'browser', title: 'Browsers' },
] as const

const percent = (value: number | null) => (value === null ? 'none' : `${value.toFixed(2)}%`)
const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`
const mebibytes = (value: number | null) => (value === null ? 'not measured' : `${Math.round(value)} MiB`)
const day = (receipt: SttReceipt) => receipt.created_at.slice(0, 10)
const byWer = (a: SttReceipt, b: SttReceipt) => a.scores.file.wer_percent - b.scores.file.wer_percent

function useReceipts(): SttReceipt[] {
  return usePluginData('stt-benchmark') as SttReceipt[]
}

/** The newest receipt for every key. */
function newest(receipts: SttReceipt[], key: (receipt: SttReceipt) => string): SttReceipt[] {
  const found = new Map<string, SttReceipt>()
  for (const receipt of [...receipts].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    found.set(key(receipt), receipt)
  }
  return [...found.values()]
}

const current = (receipts: SttReceipt[]) => newest(receipts, (r) => `${r.device.slug} ${r.engine.id}`)

function devices(receipts: SttReceipt[]): SttReceipt[][] {
  const groups = new Map<string, SttReceipt[]>()
  for (const receipt of receipts) groups.set(receipt.device.slug, [...(groups.get(receipt.device.slug) ?? []), receipt])
  return [...groups.values()]
}

const DEVICE_ORDER = { phone: 0, desktop: 1, browser: 2 }
const speedOf = (r: SttReceipt, mode: 'file' | 'live') =>
  r.speed.publishable ? `${r.speed[mode]?.rtfx.toFixed(1)}x` : 'withheld, busy computer'
/** Live transcription always cuts at pauses, also in an engine that takes files whole. */
const modeLabel = (r: SttReceipt, mode: 'file' | 'live') =>
  mode === 'file' ? `file, ${r.engine.segmentation}` : r.engine.segmentation === 'whole-clip' ? 'live' : `live, ${r.engine.segmentation}`

function Figure({ name, value, mode }: { name: string; value: string; mode?: string }): ReactNode {
  return (
    <div className={styles.figure}>
      <span className={styles.figureName}>{name}</span> <strong>{value}</strong>
      {mode ? <small> {mode}</small> : null}
    </div>
  )
}

/** Every engine beside itself on each device. */
export function Comparison(): ReactNode {
  const receipts = current(useReceipts())
  const columns = devices(receipts)
    .map(([{ device }]) => device)
    .sort((a, b) => DEVICE_ORDER[a.tier] - DEVICE_ORDER[b.tier] || a.name.localeCompare(b.name))
  const engines = newest(receipts, (r) => r.engine.id).sort((a, b) => a.engine.name.localeCompare(b.engine.name))
  return (
    <table className={styles.table}>
      <caption>The same 200 clips on every device</caption>
      <thead>
        <tr>
          <th scope="col">Engine</th>
          {columns.map((device) => (
            <th key={device.slug} scope="col">
              {device.name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {engines.map((engine) => (
          <tr key={engine.engine.id}>
            <th scope="row">
              {engine.engine.name}
              <small className={styles.block}>
                {engine.model.quantization}, {megabytes(engine.model.bytes)}
              </small>
            </th>
            {columns.map((device) => {
              const r = receipts.find((other) => other.device.slug === device.slug && other.engine.id === engine.engine.id)
              return (
                <td key={device.slug} data-label={device.name}>
                  {r ? (
                    <div>
                      <Figure name="Errors" value={percent(r.scores.file.wer_percent)} mode={modeLabel(r, 'file')} />
                      <Figure name="Speed" value={speedOf(r, 'file')} mode={modeLabel(r, 'file')} />
                      {r.speed.live ? <Figure name="Speed" value={speedOf(r, 'live')} mode={modeLabel(r, 'live')} /> : null}
                      <Figure name="Load" value={r.speed.publishable ? `${Math.round(r.cold_load_ms)} ms` : 'withheld'} />
                      <Figure name="Memory" value={mebibytes(r.memory.file_peak_mib)} mode={r.memory.file_peak_mib === null ? undefined : 'file, peak'} />
                      <small className={styles.block}>
                        {[...new Set([packageOf(r), r.engine.runtime, r.engine.accelerator.toUpperCase(), threadsOf(r)])].filter(Boolean).join(', ')}
                      </small>
                    </div>
                  ) : (
                    <small>{engine.engine.accelerator === 'gpu' ? 'Mac only' : device.tier === 'browser' ? 'not tested on web' : engine.model.name.includes('first generation') ? 'web model only' : 'no published result'}</small>
                  )}
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

interface Column {
  label: string
  cell: (receipt: SttReceipt) => ReactNode
}

/** A table on wide screens, one card per row on phones. */
function Table({ columns, rows, caption }: { columns: Column[]; rows: SttReceipt[]; caption: string }) {
  return (
    <table className={styles.table}>
      <caption>{caption}</caption>
      <thead>
        <tr>
          {columns.map(({ label }) => (
            <th key={label} scope="col">
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((receipt) => (
          <tr key={receipt.file_name}>
            {columns.map(({ label, cell }, index) =>
              index === 0 ? (
                <th key={label} scope="row">
                  {cell(receipt)}
                </th>
              ) : (
                <td key={label} data-label={label}>
                  <span>{cell(receipt)}</span>
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function rtfx(receipt: SttReceipt, mode: 'file' | 'live'): string {
  const speed = receipt.speed[mode]
  if (!speed) return 'no live mode'
  return receipt.speed.publishable ? `${speed.rtfx.toFixed(1)}x` : 'withheld'
}

const LEADERBOARD: Column[] = [
  { label: 'Engine', cell: (r) => r.engine.name },
  {
    label: 'Word errors',
    cell: (r) => (
      <>
        <strong>{percent(r.scores.file.wer_percent)}</strong>{' '}
        <small>
          {r.scores.file.wer_ci95_percent[0].toFixed(1)} to {r.scores.file.wer_ci95_percent[1].toFixed(1)}
        </small>
      </>
    ),
  },
  { label: 'Punctuation F1', cell: (r) => r.scores.file.punctuation_f1?.toFixed(2) ?? 'none' },
  { label: 'File speed', cell: (r) => rtfx(r, 'file') },
  { label: 'Live speed', cell: (r) => rtfx(r, 'live') },
  { label: 'Peak memory', cell: (r) => mebibytes(r.memory.file_peak_mib) },
  { label: 'Cold load', cell: (r) => (r.speed.publishable ? `${Math.round(r.cold_load_ms)} ms` : 'withheld') },
  { label: 'Model', cell: (r) => megabytes(r.model.bytes) },
]

function conditions({ conditions: { before, after, cooldown_s } }: SttReceipt): string {
  const parts = [`${cooldown_s} s of rest before each engine`]
  if (before.thermal && after.thermal) parts.push(`thermal state ${before.thermal} before and ${after.thermal} after`)
  if (before.battery.level_percent != null && after.battery.level_percent != null) {
    parts.push(`battery ${Math.round(before.battery.level_percent)}% before and ${Math.round(after.battery.level_percent)}% after${before.battery.charging ? ', plugged in' : ''}`)
  }
  if (before.battery.celsius != null && after.battery.celsius != null) {
    parts.push(`battery at ${before.battery.celsius} °C before and ${after.battery.celsius} °C after`)
  }
  return parts.join(', ')
}

export function Leaderboards(): ReactNode {
  const receipts = current(useReceipts())
  return TIERS.map(({ tier, title }) => {
    const groups = devices(receipts.filter((receipt) => receipt.device.tier === tier))
    return (
      <section key={tier}>
        <Heading as="h3" id={tier}>
          {title}
        </Heading>
        {groups.length === 0 ? <p>No results yet.</p> : null}
        {groups.map((group) => {
          const [{ device }] = group
          return (
            <React.Fragment key={device.slug}>
              <Table
                caption={`${device.name}, ${device.tier === 'browser' ? device.os : `${device.os} ${device.os_version}`}`}
                columns={LEADERBOARD}
                rows={[...group].sort(byWer)}
              />
              {group.some((receipt) => !receipt.speed.publishable) ? (
                <p className={styles.note}>
                  Speed and load time are withheld where the computer was busy with other work. Accuracy does not depend on it.
                </p>
              ) : null}
            </React.Fragment>
          )
        })}
      </section>
    )
  })
}

export function VersionChart(): ReactNode {
  const receipts = newest(useReceipts(), (r) => `${r.device.slug} ${r.engine.id} ${r.engine.package_version} ${r.engine.runtime}`)
  const max = Math.ceil(Math.max(1, ...receipts.map((receipt) => receipt.scores.file.wer_percent)))
  return devices(receipts).map((group) => {
    const engines = [...new Set([...group].sort(byWer).map((receipt) => receipt.engine.id))]
    return (
      <figure key={group[0].device.slug} className={styles.chart}>
        <figcaption>Word errors on {group[0].device.name}, lower is better</figcaption>
        {engines.map((id) => {
          const versions = group.filter((receipt) => receipt.engine.id === id).sort((a, b) => a.created_at.localeCompare(b.created_at))
          return (
            <div key={id} className={styles.engine}>
              <div className={styles.engineName}>{versions[0].engine.name}</div>
              {versions.map((receipt) => {
                const { wer_percent, wer_ci95_percent } = receipt.scores.file
                return (
                  <div
                    key={receipt.file_name}
                    className={styles.barRow}
                    title={`${receipt.engine.runtime}, ${day(receipt)}: ${percent(wer_percent)}, 95% interval ${percent(wer_ci95_percent[0])} to ${percent(wer_ci95_percent[1])}`}
                  >
                    <span className={styles.version}>{receipt.engine.runtime}</span>
                    <span className={styles.track}>
                      <span className={styles.bar} style={{ width: `${(100 * wer_percent) / max}%` }} />
                      <span className={styles.value}>{percent(wer_percent)}</span>
                    </span>
                  </div>
                )
              })}
            </div>
          )
        })}
      </figure>
    )
  })
}

const DISCLOSURE: Column[] = [
  { label: 'Engine', cell: (r) => r.engine.name },
  { label: 'Model', cell: (r) => r.model.name },
  { label: 'Weights', cell: (r) => `${r.model.quantization}, ${megabytes(r.model.bytes)}` },
  { label: 'Languages', cell: (r) => r.model.languages.join(', ') },
  { label: 'Published word errors', cell: (r) => (
    <Link to={r.reference.url} title={r.reference.source}>
      {percent(r.reference.wer_percent)}
      {r.reference.kind === 'published' ? '' : ', our baseline'}
    </Link>
  ) },
  { label: 'Trained on this audio?', cell: (r) => (
    <span title={r.training_overlap.evidence}>{r.training_overlap.status === 'same_corpus' ? 'Same corpus, other recordings' : 'Unknown'}</span>
  ) },
]

export function Models(): ReactNode {
  const receipts = useReceipts()
  const rows = newest(receipts, (receipt) => receipt.engine.id).sort((a, b) => a.model.bytes - b.model.bytes)
  return (
    <>
      <Table caption="What each engine ran" columns={DISCLOSURE} rows={rows} />
      {newest(receipts.filter((r) => r.known_empty.length > 0), (r) => r.engine.id).map((r) =>
        r.known_empty.map(({ clip, text, note }) => (
          <p key={`${r.engine.id} ${clip}`}>
            <strong>{r.engine.name}</strong> leaves one clip of {r.scores.file.clip_count} empty: "{text}" (<code>{clip}</code>). {note}.
          </p>
        )),
      )}
    </>
  )
}

/** The npm package in the app. A Mac runs the same engine through other bindings, which name themselves. */
const threadsOf = (r: SttReceipt) => (r.engine.threads ? `${r.engine.threads} thread${r.engine.threads === 1 ? '' : 's'}` : null)
const packageOf = ({ engine }: SttReceipt) =>
  /^\d/.test(engine.package_version) ? `${engine.package} ${engine.package_version}` : engine.package_version

const PROVENANCE: Column[] = [
  { label: 'Engine', cell: (r) => r.engine.name },
  { label: 'Device', cell: (r) => r.device.name },
  {
    label: 'Runtime',
    cell: (r) =>
      [
        ...(r.engine.package_version === r.engine.runtime ? [] : [packageOf(r)]),
        r.engine.runtime,
        r.engine.accelerator.toUpperCase(),
        threadsOf(r),
        r.binary ? `${megabytes(r.binary.bytes)} of engine code` : null,
        r.memory.live_peak_mib != null ? `${mebibytes(r.memory.live_peak_mib)} at most while live` : null,
      ]
        .filter(Boolean)
        .join(', '),
  },
  {
    label: 'Other errors',
    cell: (r) => `${percent(r.scores.file.cer_percent)} of characters, ${percent(r.scores.file.raw_wer_percent)} of raw words`,
  },
  { label: 'Conditions', cell: conditions },
  { label: 'Receipt', cell: (r) => (
    <>
      <Link to={`${REPO}/blob/main/benchmarks/stt/results/${r.file_name}`}>{day(r)}</Link>, commit{' '}
      <Link to={`${REPO}/commit/${r.build.commit}`}>{r.build.commit.slice(0, 8)}</Link>
    </>
  ) },
]

export function Receipts(): ReactNode {
  const rows = [...useReceipts()].sort((a, b) => b.created_at.localeCompare(a.created_at))
  return <Table caption="Every published run, newest first" columns={PROVENANCE} rows={rows} />
}
