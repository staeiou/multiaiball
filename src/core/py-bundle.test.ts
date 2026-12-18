import { execFile, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { readdirSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'

import { freezeRun } from './freeze'
import { buildBundleZip } from './py'
import { RUNTIME_PACKAGE_FILES } from './py/runtime-files'
import { presetById } from './providers/presets'
import { GPT_LIKE, ROLES, ROWS } from './testing/fixtures'

const execFileAsync = promisify(execFile)

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const runtimeDir = join(root, 'src', 'core', 'py', 'runtime')

function hasPython(): boolean {
  const probe = `
import sys
sys.path.insert(0, sys.argv[1])
try:
    import multiaiball.frozen, pandas
except ModuleNotFoundError as exc:
    if exc.name and not exc.name.startswith('multiaiball'):
        sys.exit(3)
    raise
`
  try {
    execFileSync('python3', ['-c', probe, runtimeDir], { stdio: 'ignore' })
    return true
  } catch (error) {
    const e = error as NodeJS.ErrnoException & { status?: number }
    if (e.code === 'ENOENT' || e.status === 3) return false
    throw error
  }
}

const pythonAvailable = hasPython()

describe.skipIf(!pythonAvailable)('extracted Python bundle round trip', () => {
  it('packs the runtime and runs a keyed or keyless custom endpoint', { timeout: 30_000 }, async () => {
    const requests: Array<{ headers: Record<string, string | string[] | undefined>; body: Record<string, unknown> }> = []
    const server = createServer((req, res) => {
      let raw = ''
      req.on('data', chunk => { raw += chunk })
      req.on('end', () => {
        const body = JSON.parse(raw) as Record<string, unknown>
        requests.push({ headers: req.headers, body })
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({
          id: 'chatcmpl_test', object: 'chat.completion', model: body.model,
          choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify({ frame: 'civic', score: 3 }) }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        }))
      })
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const port = (server.address() as AddressInfo).port
    const dir = mkdtempSync(join(tmpdir(), 'multiaiball-bundle-'))
    try {
      const rows = ROWS.slice(0, 2)
      const run = await freezeRun({
        preset: presetById('custom'),
        baseUrl: `http://127.0.0.1:${port}/v1`,
        source: { name: 'articles.csv', bytes: 1, sha256: 'x', rowCount: rows.length },
        rows,
        roles: ROLES,
        partition: { examples: [], targets: [0, 1], ambiguous: [] },
        systemTemplate: 'Decide the frame for {{text}}.',
        itemTemplate: '{{text}}',
        contract: { fields: [{ name: 'frame', type: 'enum', values: ['economic', 'civic'] }, { name: 'score', type: 'integer' }] },
        parserId: 'json-unstack',
        models: [{ model: { ...GPT_LIKE, id: 'local-test' }, settings: { extras: {} } }],
        shared: { outputLength: 64, temperature: 0.5, effort: 'low', responseFormat: 'auto' },
        repeats: 1,
        concurrency: 1,
        retries: 0,
        timeoutMs: 5000,
      })

      const blob = await buildBundleZip(run, 'Roundtrip')
      const zip = await JSZip.loadAsync(await blob.arrayBuffer())
      const expectedFiles = ['experiment.json', 'cases.csv', 'experiment.py', 'requirements.txt', 'README.md', ...Object.keys(RUNTIME_PACKAGE_FILES)]
      for (const name of expectedFiles) expect(zip.file(name), name).not.toBeNull()
      const onDisk = readdirSync(join(runtimeDir, 'multiaiball')).filter(f => f.endsWith('.py')).map(f => `multiaiball/${f}`).sort()
      expect(Object.keys(RUNTIME_PACKAGE_FILES).sort()).toEqual(onDisk)

      for (const [name, entry] of Object.entries(zip.files)) {
        if (entry.dir) continue
        const dest = join(dir, name)
        mkdirSync(dirname(dest), { recursive: true })
        writeFileSync(dest, await entry.async('nodebuffer'))
      }

      const experiment = JSON.parse(readFileSync(join(dir, 'experiment.json'), 'utf8')) as {
        apiKeyEnv: Record<string, string>
        apiKeyRequired: string[]
      }
      expect(experiment.apiKeyEnv.custom).toBe('CUSTOM_API_KEY')
      expect(experiment.apiKeyRequired).toContain('openai')
      expect(experiment.apiKeyRequired).not.toContain('custom')

      const envWithoutKey = { ...process.env }
      delete envWithoutKey.CUSTOM_API_KEY
      await execFileAsync('python3', ['experiment.py', '--output', 'jsonl', '--concurrent', '1', '--rate-limit', '1000'], { cwd: dir, env: envWithoutKey })

      const outputFile = readdirSync(dir).find(f => f.startsWith('results_') && f.endsWith('.jsonl'))
      expect(outputFile).toBeDefined()
      const records = readFileSync(join(dir, outputFile!), 'utf8').trim().split('\n').map(line => JSON.parse(line) as Record<string, unknown>)
      expect(records.map(r => r.ordinal)).toEqual([0, 1])
      expect(records.every(r => typeof r.ordinal === 'number')).toBe(true)
      expect(records.map(r => r.text)).toEqual(rows.map(r => r.text))
      expect(records.map(r => r.parsed_frame)).toEqual(['civic', 'civic'])
      expect(requests).toHaveLength(2)
      expect(requests.every(r => r.headers.authorization === undefined)).toBe(true)

      await execFileAsync('python3', ['experiment.py', '--output', 'jsonl', '--concurrent', '1', '--rate-limit', '1000', '--db-file', 'keyed.db', '--output-file', 'keyed.jsonl'], {
        cwd: dir,
        env: { ...process.env, CUSTOM_API_KEY: 'secret-test-key' },
      })
      expect(requests).toHaveLength(4)
      expect(requests.slice(2).every(r => r.headers.authorization === 'Bearer secret-test-key')).toBe(true)
    } finally {
      server.close()
      await once(server, 'close')
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
