import assert from 'node:assert/strict'
import { mkdtemp, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { cleanStaleViteLocks, looksLikeProjectVite } from '../scripts/dev.mjs'

const root = 'F:\\lemo-studio-unified'

test('command line Vite proyek ini dikenali, proses sistem tidak', () => {
  assert.equal(
    looksLikeProjectVite(
      '"C:\\Program Files\\nodejs\\node.exe" F:\\lemo-studio-unified\\node_modules\\vite\\bin\\vite.js',
      root,
    ),
    true,
  )
  assert.equal(looksLikeProjectVite('C:\\Windows\\System32\\NisSrv.exe', root), false)
  assert.equal(looksLikeProjectVite(null, root), false)
  // Vite proyek lain bukan lock kita yang sah.
  assert.equal(
    looksLikeProjectVite('node D:\\proyek-lain\\node_modules\\vite\\bin\\vite.js', root),
    false,
  )
})

test('lock PID dipakai ulang proses lain dibuang, Vite asli dibiarkan', async () => {
  const lockDir = await mkdtemp(path.join(tmpdir(), 'lemo-vite-lock-'))
  await writeFile(path.join(lockDir, 'basi.json'), JSON.stringify({ pid: 2024, command: 'dev' }))
  await writeFile(path.join(lockDir, 'mati.json'), JSON.stringify({ pid: 999999, command: 'dev' }))
  await writeFile(path.join(lockDir, 'asli.json'), JSON.stringify({ pid: 4242, command: 'dev' }))
  await writeFile(path.join(lockDir, 'rusak.json'), 'bukan json')

  const removed = await cleanStaleViteLocks(lockDir, {
    root,
    alive: (pid) => pid !== 999999,
    readCommandLine: async (pid) =>
      pid === 4242
        ? 'node F:\\lemo-studio-unified\\node_modules\\vite\\bin\\vite.js'
        : null, // PID 2024 sekarang proses sistem, command line tak terbaca
  })

  assert.deepEqual(
    removed.map((entry) => entry.pid).sort((a, b) => a - b),
    [2024, 999999],
  )
  assert.deepEqual((await readdir(lockDir)).sort(), ['asli.json', 'rusak.json'])
})
