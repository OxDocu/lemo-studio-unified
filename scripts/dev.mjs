// Dev launcher: bersihkan lock Vite basi sebelum menjalankan Vite.
//
// Vite 8 menulis lock di node_modules/.vite/lock/*.json berisi PID proses
// dev. Kalau app ditutup paksa (mis. PC dimatikan), lock itu tertinggal.
// Vite memang membuang lock yang PID-nya mati, TAPI kalau PID lama sudah
// dipakai ulang proses lain (di Windows bisa proses sistem seperti NisSrv),
// Vite mengira dev server lama masih jalan dan menolak start:
//   "Found another Vite dev process for this project ... (PID xxxx)"
// Padahal proses itu bukan Vite sama sekali dan tidak bisa dimatikan user.
//
// Script ini memeriksa tiap lock: kalau PID-nya bukan proses Vite proyek
// ini (atau sudah mati), lock-nya dibuang. Kalau benar Vite proyek ini
// yang masih jalan, lock dibiarkan dan Vite memberi pesan seperti biasa
// (port 1420 strictPort juga akan menolak server kedua).
//
// Argumen diteruskan ke Vite, jadi bypass manual tetap bisa:
//   npm run dev -- --bypass-lock
import { execFile, spawn } from 'node:child_process'
import { readdir, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code !== 'ESRCH'
  }
}

// Command line proses lain; null kalau tidak bisa dibaca (proses sistem
// Windows seperti NisSrv menolak dibaca user biasa — itu justru tanda
// lock-nya basi, karena Vite dev milik user pasti bisa dibaca).
export function readProcessCommandLine(pid) {
  return new Promise((resolve) => {
    const [command, args] =
      process.platform === 'win32'
        ? [
            'powershell.exe',
            [
              '-NoLogo',
              '-NoProfile',
              '-NonInteractive',
              '-Command',
              `(Get-CimInstance Win32_Process -Filter 'ProcessId = ${pid}').CommandLine`,
            ],
          ]
        : ['ps', ['-p', String(pid), '-o', 'args=']]
    execFile(command, args, { timeout: 5000, windowsHide: true }, (error, stdout) => {
      const text = String(stdout ?? '').trim()
      resolve(error || !text ? null : text)
    })
  })
}

export function looksLikeProjectVite(commandLine, root = projectRoot) {
  if (!commandLine) return false
  const normalized = commandLine.replaceAll('\\', '/').toLowerCase()
  const normalizedRoot = root.replaceAll('\\', '/').toLowerCase()
  return normalized.includes('vite') && normalized.includes(normalizedRoot)
}

export async function cleanStaleViteLocks(
  lockDir = path.join(projectRoot, 'node_modules', '.vite', 'lock'),
  { readCommandLine = readProcessCommandLine, alive = isProcessAlive, root = projectRoot } = {},
) {
  let files
  try {
    files = await readdir(lockDir)
  } catch {
    return []
  }
  const removed = []
  for (const file of files) {
    if (!file.endsWith('.json')) continue
    const lockPath = path.join(lockDir, file)
    let record
    try {
      record = JSON.parse(await readFile(lockPath, 'utf8'))
    } catch {
      continue
    }
    const pid = record?.pid
    if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) continue
    const stale = !alive(pid) || !looksLikeProjectVite(await readCommandLine(pid), root)
    if (!stale) continue
    await rm(lockPath, { force: true })
    removed.push({ file, pid })
  }
  return removed
}

async function main() {
  const removed = await cleanStaleViteLocks()
  for (const { pid } of removed) {
    console.log(`[dev] Lock Vite basi dibuang (PID ${pid} bukan Vite proyek ini).`)
  }
  const viteBin = path.join(projectRoot, 'node_modules', 'vite', 'bin', 'vite.js')
  const child = spawn(process.execPath, [viteBin, ...process.argv.slice(2)], {
    cwd: projectRoot,
    stdio: 'inherit',
  })
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => child.kill(signal))
  }
  child.on('exit', (code, signal) => {
    if (signal) process.kill(process.pid, signal)
    else process.exit(code ?? 0)
  })
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
