#!/usr/bin/env node
/** Offline replay of recorded verifier decisions: threshold sweep and parser drift, no model calls. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseStatisticsRecords, replayDecisionScores, sweepThresholds } from '../lib/replay.js'

const DEFAULT_THRESHOLDS = [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.9]

function parseArgs(argv) {
  const options = { dirs: [], thresholds: DEFAULT_THRESHOLDS, json: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--dir') { const value = argv[index + 1]; if (value) { options.dirs.push(value); index += 1 } }
    else if (arg === '--thresholds') {
      const value = argv[index + 1]
      if (value) {
        const parsed = value.split(',').map(entry => Number(entry.trim())).filter(entry => Number.isFinite(entry) && entry >= 0 && entry <= 1)
        if (parsed.length > 0) options.thresholds = parsed
        index += 1
      }
    } else if (arg === '--json') options.json = true
    else if (arg === '--help' || arg === '-h') { console.log('usage: node scripts/eval-replay.mjs [--dir <topic-dir>]... [--thresholds 0.5,0.65] [--json]'); process.exit(0) }
  }
  return options
}

function findVerifierDirs(root) {
  const found = []
  const visit = (directory, depth) => {
    let entries
    try { entries = readdirSync(directory, { withFileTypes: true }) } catch { return }
    if (directory.endsWith('verifier')) { found.push(directory); return }
    if (depth > 3) return
    for (const entry of entries) if (entry.isDirectory()) visit(join(directory, entry.name), depth + 1)
  }
  try { if (statSync(root).isDirectory()) visit(root, 0) } catch { /* missing root: no data */ }
  return found
}

function readIfPresent(file) {
  try { return readFileSync(file, 'utf8') } catch { return undefined }
}

const options = parseArgs(process.argv.slice(2))
const roots = options.dirs.length > 0 ? options.dirs : [join(homedir(), '.dsh', 'sessions')]
const dirs = roots.flatMap(findVerifierDirs)

const invocations = []
const decisions = []
for (const directory of dirs) {
  const statistics = readIfPresent(join(directory, 'statistics-v1.json'))
  if (statistics !== undefined) invocations.push(...parseStatisticsRecords(statistics))
  const decisionsText = readIfPresent(join(directory, 'decisions-v1.json'))
  if (decisionsText === undefined) continue
  try {
    const document = JSON.parse(decisionsText)
    for (const record of Array.isArray(document.records) ? document.records : []) {
      for (const call of Array.isArray(record.calls) ? record.calls : []) decisions.push(call)
    }
  } catch { /* an unreadable snapshot file is not a reason to fail the replay */ }
}

const rows = sweepThresholds(invocations, options.thresholds)
const replay = replayDecisionScores(decisions)
const byChannel = new Map()
for (const row of replay) {
  const bucket = byChannel.get(row.channel) ?? { channel: row.channel, match: 0, drift: 0, unreadable: 0, 'not-scored': 0 }
  bucket[row.mode] += 1
  byChannel.set(row.channel, bucket)
}

if (options.json) {
  console.log(JSON.stringify({ topics: dirs.length, invocations: invocations.length, thresholds: rows, parser: [...byChannel.values()] }, null, 2))
} else {
  console.log('LLM verifier offline replay')
  console.log('  topics scanned     ' + dirs.length)
  console.log('  invocations        ' + invocations.length)
  console.log('  threshold sweep')
  for (const row of rows) console.log('    ' + row.threshold.toFixed(2) + '  accepted ' + row.accepted + '/' + row.total + '  ' + JSON.stringify({ rejectedVerdict: row.rejectedVerdict, rejectedMean: row.rejectedMean, rejectedCriterion: row.rejectedCriterion, unscored: row.unscored }))
  console.log('  parser replay')
  for (const row of byChannel.values()) console.log('    ' + row.channel + '  match ' + row.match + ' / drift ' + row.drift + ' / unreadable ' + row.unreadable + ' / not-scored ' + row['not-scored'])
}
