import assert from 'node:assert/strict'
import test from 'node:test'

// Mirror of the pure helpers in src/lib/productionLibrary.ts
// (kept dependency-free so node --test can run without a TS loader).
function formatBytes(bytes) {
  if (!bytes) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`
}
function groupProductionItems(items) {
  const groups = []
  for (const item of items) {
    const key = item.projectId ?? 0
    let group = groups.find((candidate) => candidate.projectId === key)
    if (!group) {
      group = { projectId: key, productName: item.productName || `Proyek ${key || ''}`.trim(), items: [] }
      groups.push(group)
    }
    group.items.push(item)
  }
  return groups
}
function fullCopyText(item) {
  return [(item.description ?? '').trim(), (item.hashtags ?? []).join(' ')]
    .filter(Boolean)
    .join('\n\n')
}
function parseHashtags(text) {
  return text
    .split(/[\s,]+/)
    .map((tag) => tag.trim())
    .filter(Boolean)
    .map((tag) => (tag.startsWith('#') ? tag : `#${tag}`))
}

test('group per proyek menjaga urutan video terbaru', () => {
  const groups = groupProductionItems([
    { projectId: 9, productName: 'HABOTEST HT123', fileName: 'a.mp4' },
    { projectId: 8, productName: 'Tisu Sepatu', fileName: 'b.mp4' },
    { projectId: 9, productName: 'HABOTEST HT123', fileName: 'c.mp4' },
  ])
  assert.equal(groups.length, 2)
  assert.equal(groups[0].items.length, 2)
  assert.equal(groups[1].productName, 'Tisu Sepatu')
})

test('salin semua = deskripsi + hashtag', () => {
  assert.equal(
    fullCopyText({ description: 'Klik link-nya ya!', hashtags: ['#habotest', '#fyp'] }),
    'Klik link-nya ya!\n\n#habotest #fyp',
  )
  assert.equal(fullCopyText({ description: 'Halo', hashtags: [] }), 'Halo')
})

test('parse hashtag dari edit', () => {
  assert.deepEqual(parseHashtags('#habotest multimeter, #fyp'), [
    '#habotest',
    '#multimeter',
    '#fyp',
  ])
})

test('format ukuran file', () => {
  assert.equal(formatBytes(0), '—')
  assert.equal(formatBytes(2048), '2 KB')
  assert.equal(formatBytes(5 * 1024 * 1024), '5,0 MB')
})
