import assert from 'node:assert/strict'
import test from 'node:test'
import {
  activeCaption,
  approvePieces,
  captionRowsForPiece,
  coverTitleText,
  buildCombinations,
  cancelledProgress,
  cancelSummary,
  buildDescription,
  campaignMusicSummary,
  combinationCaptions,
  combinationDuration,
  combinationPreviewTimeline,
  locateCombinationPreview,
  hookBoxLines,
  normalizeVariation,
  renderVariationFor,
  duplicatePieceIds,
  freshCampaignProject,
  defaultCampaignMusic,
  localMarks,
  normalizeCampaignMusic,
  normalizeCaptionByRole,
  needsPreviewProxy,
  piecePreviewRelative,
  piecePreviewWindow,
  piecesFromMarks,
  preservePieceDecisions,
  refreshPieceTextFromSegments,
  resumePlan,
  sanitizeSavedStatus,
  sortForReview,
  uniqueCoverTitles,
} from '../src/lib/campaignClipper.ts'

const seg = (id, start, end, text) => ({ id, start, end, text, words: [] })
const segments = [
  seg('s1', 0, 3, 'Stop jangan beli heels sebelum lihat ini'),
  seg('s2', 3, 9, 'Solnya empuk dipakai jalan seharian tetap nyaman'),
  seg('s3', 9, 12, 'Cek keranjang kuning sekarang juga'),
]

test('transkrip ditandai Hook Isi CTA lalu jadi potongan', () => {
  const pieces = piecesFromMarks('/footage/clara.mp4', segments, localMarks(segments))
  assert.deepEqual(pieces.map((p) => p.role), ['hook', 'isi', 'cta'])
  assert.equal(pieces[0].captions[0].start, 0)
})

test('skor tertinggi tampil duluan dan duplikat ditandai turun', () => {
  const base = piecesFromMarks('/footage/clara.mp4', segments, [
    { segmentId: 's1', role: 'hook', reason: 'kuat', score: 95 },
    { segmentId: 's2', role: 'isi', reason: 'demo', score: 80 },
    { segmentId: 's3', role: 'cta', reason: 'ajakan', score: 70 },
  ])
  const dup = { ...base[1], id: 'dup', score: 99 }
  const all = [...base, dup]
  assert.ok(duplicatePieceIds(all).has(base[1].id))
  const sorted = sortForReview(all)
  assert.equal(sorted[0].id, 'dup')
  assert.equal(sorted[sorted.length - 1].id, base[1].id)
})

test('kombinasi hanya dari disetujui + caption bergeser + deskripsi wajib', () => {
  const pieces = piecesFromMarks('/footage/clara.mp4', segments, localMarks(segments))
    .map((p) => ({ ...p, status: 'approved', cutPath: `/review/${p.role}.mp4` }))
  const combos = buildCombinations(pieces, true, 30)
  assert.equal(combos.length, 1)
  const captions = combinationCaptions(combos[0])
  assert.ok(captions.some((c) => c.start === 3))
  assert.ok(captions.some((c) => c.start === 9))
  assert.ok(captions.every((c) => c.text.split(' ').length <= 6))
  const description = buildDescription({
    campaignName: 'Patris',
    combo: combos[0],
    hashtags: '#patris #heelswanita',
    tag: '@patrisofficialstore',
  })
  assert.match(description, /@patrisofficialstore/)
  assert.match(description, /#patris/)
  // CTA opsional mati -> tetap satu kombinasi tanpa CTA.
  assert.equal(buildCombinations(pieces, false, 30)[0].cta, null)
  // Belum disetujui -> tidak ada kombinasi.
  assert.equal(buildCombinations(pieces.map((p) => ({ ...p, status: 'pending' })), true, 30).length, 0)
})

test('caption panjang dipecah pendek mengikuti waktu, bukan tampil sekaligus', () => {
  const long = 'Harga normal empat ratus dua puluh lima ribu sekarang seratus enam puluh dua ribu saja dia mumpuk ini mumpuk seratus persen yang pastinya baru'
  const piece = {
    id: 'p', sourcePath: '/x.mov', sourceName: 'x.mov', role: 'isi',
    start: 4, end: 37, text: long, reason: '', score: 90, status: 'pending',
    captions: [{ start: 0, end: 33, text: long }],
  }
  const rows = captionRowsForPiece(piece)
  assert.ok(rows.length >= 4)
  assert.ok(rows.every((r) => r.text.split(' ').length <= 6))
  assert.equal(rows[0].start, 0)
  assert.ok(Math.abs(rows[rows.length - 1].end - 33) < 0.001)
  assert.notEqual(activeCaption(piece, 0), activeCaption(piece, 30))
  assert.ok(activeCaption(piece, 0).length < long.length)
})

test('resume: file berpotongan dilewati, transkrip tersimpan dipakai lagi', () => {
  const pieces = piecesFromMarks('/footage/selesai.mp4', segments, localMarks(segments))
  const plan = resumePlan(
    ['/footage/selesai.mp4', '/footage/transkrip-saja.mp4', '/footage/baru.mp4'],
    pieces,
    { '/footage/transkrip-saja.mp4': segments },
  )
  assert.deepEqual(plan.done, ['/footage/selesai.mp4'])
  assert.deepEqual(plan.reuseTranscript, ['/footage/transkrip-saja.mp4'])
  assert.deepEqual(plan.todo, ['/footage/baru.mp4'])
  const status = sanitizeSavedStatus({ a: 'Whisper mentranskrip…', b: '3 potongan ditandai AI' })
  assert.match(status.a, /Terputus/)
  assert.equal(status.b, '3 potongan ditandai AI')
})

test('preview potongan main di jendela start-end, durasi potongan bukan video utuh', () => {
  const cta = { id: 'c', sourcePath: '/v.mp4', sourceName: 'v.mp4', role: 'cta', start: 48, end: 52, text: '', reason: '', score: 55, status: 'pending', captions: [] }
  assert.deepEqual(piecePreviewWindow(cta), { start: 48, end: 52, duration: 4 })
  assert.equal(piecePreviewRelative(cta, 48), 0)
  assert.equal(piecePreviewRelative(cta, 50), 2)
  assert.equal(piecePreviewRelative(cta, 60), 4)
  const cut = { ...cta, cutPath: '/review/cta.mp4' }
  assert.deepEqual(piecePreviewWindow(cut), { start: 0, end: 4, duration: 4 })
  assert.equal(piecePreviewRelative(cut, 3), 3)
})

test('preview MOV/codec asing lewat proxy, jendela proxy mulai dari nol', () => {
  assert.equal(needsPreviewProxy('/footage/IMG_0782.MOV'), true)
  assert.equal(needsPreviewProxy('F:\\bahan\\clara.mp4'), false)
  const piece = { id: 'p', sourcePath: '/v.mov', sourceName: 'v.mov', role: 'isi', start: 48, end: 52, text: '', reason: '', score: 1, status: 'pending', captions: [] }
  assert.deepEqual(piecePreviewWindow(piece, true), { start: 0, end: 4, duration: 4 })
  assert.equal(piecePreviewRelative(piece, 2, true), 2)
})

test('target durasi: Isi menyesuaikan, perkiraan durasi klip final tampil', () => {
  const pieces = piecesFromMarks('/footage/clara.mp4', segments, localMarks(segments))
    .map((p) => ({ ...p, status: 'approved', cutPath: `/review/${p.role}.mp4` }))
  // Hook 3d + Isi 6d + CTA 3d = 12d; target 10d -> Isi dipangkas jadi 4d.
  const combos = buildCombinations(pieces, true, 30, 10)
  assert.equal(combos.length, 1)
  assert.equal(combos[0].plannedDuration, 10)
  assert.equal(combos[0].plan[1].duration, 4)
  assert.equal(combinationDuration(combos[0]), 10)
  // Caption sesudah pangkasan Isi tidak ikut.
  assert.ok(combinationCaptions(combos[0]).every((c) => c.end <= 10))
  // Target 0 = apa adanya.
  assert.equal(buildCombinations(pieces, true, 30, 0)[0].plannedDuration, 12)
})

test('preview gabungan satu timeline Hook+Isi+CTA sesuai perkiraan total', () => {
  // Kasus pengguna: Klip 1 perkiraan 30d (Hook 5,6 + Isi 22,2 + CTA 2,2)
  // tetapi preview lama tampil 0:05 karena hanya durasi Hook.
  const mk = (role, start, end) => ({
    id: role, sourcePath: '/footage/magie.mov', sourceName: 'magie black.mov',
    role, start, end, text: role, reason: '', score: 90,
    status: 'approved', cutPath: `/review/${role}.mp4`, captions: [],
  })
  const combo = buildCombinations([
    mk('hook', 0, 5.6), mk('isi', 5.6, 40), mk('cta', 40, 42.2),
  ], true, 5, 30)[0]
  assert.equal(combinationDuration(combo), 30)
  const timeline = combinationPreviewTimeline(combo)
  assert.deepEqual(timeline.map((row) => row.piece.role), ['hook', 'isi', 'cta'])
  assert.deepEqual(timeline.map((row) => Number(row.offset.toFixed(1))), [0, 5.6, 27.8])
  assert.deepEqual(timeline.map((row) => Number(row.duration.toFixed(1))), [5.6, 22.2, 2.2])
  assert.equal(timeline[2].end, 30)
  // Seek global memetakan ke bagian + waktu lokal yang benar.
  assert.deepEqual(
    (({ partIndex, localSeconds }) => [partIndex, Number(localSeconds.toFixed(1))])(
      locateCombinationPreview(combo, 0)),
    [0, 0],
  )
  assert.deepEqual(
    (({ partIndex, localSeconds }) => [partIndex, Number(localSeconds.toFixed(1))])(
      locateCombinationPreview(combo, 10)),
    [1, 4.4],
  )
  assert.deepEqual(
    (({ partIndex, localSeconds }) => [partIndex, Number(localSeconds.toFixed(1))])(
      locateCombinationPreview(combo, 29)),
    [2, 1.2],
  )
  // Di luar total dijepit ke ujung CTA, bukan bagian kosong.
  const end = locateCombinationPreview(combo, 99)
  assert.equal(end.partIndex, 2)
  assert.equal(Number(end.localSeconds.toFixed(1)), 2.2)
})


test('benerin transkrip + tandai ulang mempertahankan keputusan review', () => {
  const oldPieces = piecesFromMarks('/footage/clara.mp4', segments, localMarks(segments))
    .map((piece, i) => ({
      ...piece,
      status: i === 1 ? 'approved' : i === 2 ? 'rejected' : 'pending',
      cutPath: `/review/${piece.role}.mp4`,
    }))
  const corrected = segments.map((segment) => segment.id === 's2'
    ? { ...segment, text: 'Solnya empuk, dipakai jalan seharian tetap nyaman' }
    : segment)
  const fresh = piecesFromMarks('/footage/clara.mp4', corrected, [
    { segmentId: 's1', role: 'hook', reason: 'kuat', score: 90 },
    { segmentId: 's2', role: 'isi', reason: 'demo', score: 85 },
    { segmentId: 's3', role: 'cta', reason: 'ajakan', score: 80 },
  ])
  const merged = preservePieceDecisions(oldPieces, fresh)
  assert.equal(merged[1].status, 'approved')
  assert.equal(merged[1].cutPath, '/review/isi.mp4')
  assert.equal(merged[2].status, 'rejected')
  assert.match(merged[1].text, /Solnya empuk,/)
  // Rentang berubah sesudah tandai ulang: cutPath lama tidak boleh ikut.
  const shifted = preservePieceDecisions(oldPieces, [{ ...fresh[1], start: 4, end: 9 }])
  assert.equal(shifted[0].status, 'approved')
  assert.equal(shifted[0].cutPath, undefined)
  // Cadangan tandai ulang gagal: teks/caption diperbarui, peran tetap.
  const refreshed = refreshPieceTextFromSegments(oldPieces, '/footage/clara.mp4', corrected)
  assert.match(refreshed[1].text, /Solnya empuk,/)
  assert.equal(refreshed[1].role, 'isi')
  assert.equal(refreshed[1].status, 'approved')
})

test('setujui semua / skor >=80: yang dibuang tetap dibuang, duplikat tetap ditandai', () => {
  const base = piecesFromMarks('/footage/clara.mp4', segments, [
    { segmentId: 's1', role: 'hook', reason: 'kuat', score: 95 },
    { segmentId: 's2', role: 'isi', reason: 'demo', score: 80 },
    { segmentId: 's3', role: 'cta', reason: 'ajakan', score: 70 },
  ])
  const dup = { ...base[1], id: 'dup', score: 99 }
  const rejected = { ...base[0], id: 'rejected-hook', score: 100, status: 'rejected' }
  const all = [...base, dup, rejected]
  const high = approvePieces(all, 80)
  assert.equal(high.find((p) => p.id === base[0].id).status, 'approved')
  assert.equal(high.find((p) => p.id === base[1].id).status, 'approved')
  assert.equal(high.find((p) => p.id === base[2].id).status, 'pending')
  assert.equal(high.find((p) => p.id === 'rejected-hook').status, 'rejected')
  // Duplikat yang ikut disetujui tetap terdeteksi/ditandai.
  assert.ok(duplicatePieceIds(high).has(base[1].id))
  const everything = approvePieces(all)
  assert.equal(everything.find((p) => p.id === base[2].id).status, 'approved')
  assert.equal(everything.find((p) => p.id === 'rejected-hook').status, 'rejected')
})

test('5 video final saja: skor tinggi menyebar, pasangan Hook+Isi tidak diulang', () => {
  const piece = (id, role, score) => ({
    id, sourcePath: `/footage/${id}.mp4`, sourceName: `${id}.mp4`, role,
    start: 0, end: 5, text: id, reason: '', score, status: 'approved',
    cutPath: `/review/${id}.mp4`, captions: [],
  })
  const pieces = [
    piece('hook-a', 'hook', 100), piece('hook-b', 'hook', 90), piece('hook-c', 'hook', 80),
    piece('isi-a', 'isi', 100), piece('isi-b', 'isi', 90), piece('isi-c', 'isi', 80),
    piece('cta-a', 'cta', 100), piece('cta-b', 'cta', 99), piece('cta-c', 'cta', 98),
  ]
  const combos = buildCombinations(pieces, true, 5, 30)
  assert.equal(combos.length, 5)
  // Skor total tertinggi duluan.
  assert.equal(combos[0].hook.id, 'hook-a')
  assert.equal(combos[0].isi.id, 'isi-a')
  assert.equal(combos[0].cta.id, 'cta-a')
  // Final berikutnya menyebar ke potongan lain, bukan mengulang yang sama.
  assert.equal(new Set(combos.slice(0, 3).map((c) => c.hook.id)).size, 3)
  assert.equal(new Set(combos.slice(0, 3).map((c) => c.isi.id)).size, 3)
  // Bukan 5 final yang sama beda CTA saja.
  const pairs = combos.map((c) => `${c.hook.id}__${c.isi.id}`)
  assert.equal(new Set(pairs).size, pairs.length)
})

test('saklar caption per kolom Hook/Isi/CTA: yang mati saja yang hilang', () => {
  const pieces = piecesFromMarks('/footage/clara.mp4', segments, localMarks(segments))
    .map((p) => ({ ...p, status: 'approved', cutPath: `/review/${p.role}.mp4` }))
  const combos = buildCombinations(pieces, true, 5, 30)
  assert.equal(combos.length, 1)
  assert.ok(combinationCaptions(combos[0]).length > 0)
  assert.ok(combinationCaptions(combos[0], true).length > 0)
  assert.deepEqual(combinationCaptions(combos[0], false), [])
  // Per peran: Hook mati -> caption Hook hilang, Isi+CTA tetap di waktunya.
  const noHook = combinationCaptions(combos[0], { hook: false, isi: true, cta: true })
  assert.ok(noHook.length > 0 && noHook.every((c) => c.start >= 3))
  assert.ok(noHook.some((c) => c.start === 9))
  // Isi mati -> Hook+CTA tetap, tidak ada caption di rentang Isi (3-9).
  const noIsi = combinationCaptions(combos[0], { hook: true, isi: false, cta: true })
  assert.ok(noIsi.some((c) => c.start === 0) && noIsi.some((c) => c.start === 9))
  assert.ok(noIsi.every((c) => c.start < 3 || c.start >= 9))
  // CTA mati -> tidak ada caption mulai 9.
  const noCta = combinationCaptions(combos[0], { hook: true, isi: true, cta: false })
  assert.ok(noCta.length > 0 && noCta.every((c) => c.start < 9))
  // Semua mati = kosong; simpanan lama global jadi nilai awal ketiganya.
  assert.deepEqual(combinationCaptions(combos[0], { hook: false, isi: false, cta: false }), [])
  assert.deepEqual(normalizeCaptionByRole(undefined, false), { hook: false, isi: false, cta: false })
  assert.deepEqual(normalizeCaptionByRole({ isi: false }, true), { hook: true, isi: false, cta: true })
  assert.deepEqual(normalizeCaptionByRole(undefined, undefined), { hook: true, isi: true, cta: true })
})


test('5 final menyebar footage/produk: sumber sama berulang kena penalti', () => {
  const piece = (id, sourceName, role, score) => ({
    id, sourcePath: `/footage/${sourceName}`, sourceName, role,
    start: 0, end: role === 'isi' ? 21 : 4, text: id, reason: '', score,
    status: 'approved', cutPath: `/review/${id}.mp4`, captions: [],
  })
  const pieces = []
  // Tiga footage teratas skornya paling tinggi (kasus Patris kemarin).
  for (let i = 0; i < 3; i++) {
    pieces.push(piece(`hook-clara-${i}`, 'voilaviolen - Clara hitam.mp4', 'hook', 95 - i))
    pieces.push(piece(`isi-lenora-${i}`, 'elaamustakim - lenora mauve.mp4', 'isi', 95 - i))
    pieces.push(piece(`cta-magie-${i}`, 'alkamelia - magie black.mov', 'cta', 95 - i))
  }
  // Alternatif skor sedikit lebih rendah dari footage/produk lain.
  const alt = [
    ['rrarania - christa sandal.mov', 'screen - rosalind cream.mp4', 'nabila - esther beige.mp4'],
    ['vnytm - rosalind mules.mov', 'windy - clara grey.mov', 'delsieet - carisha hitam.mp4'],
    ['ekanga - leona black.mov', 'farhdiba - rosalind hitam.mov', 'hommegos - evelyn black.mov'],
    ['yesiii - evelyn ivory.mp4', 'piledriver - clara black.mp4', 'ruparu - esther beige.mov'],
  ]
  alt.forEach(([hook, isi, cta], i) => {
    pieces.push(piece(`hook-alt-${i}`, hook, 'hook', 86))
    pieces.push(piece(`isi-alt-${i}`, isi, 'isi', 86))
    pieces.push(piece(`cta-alt-${i}`, cta, 'cta', 86))
  })
  const combos = buildCombinations(pieces, true, 5, 30)
  assert.equal(combos.length, 5)
  assert.ok(combos.every((c) => Math.abs(c.plannedDuration - 30) <= 1))
  // Bukan 5 final dari 3 footage yang sama: tiap peran menyebar.
  assert.ok(new Set(combos.map((c) => c.hook.sourcePath)).size >= 4)
  assert.ok(new Set(combos.map((c) => c.isi.sourcePath)).size >= 4)
  assert.ok(new Set(combos.map((c) => c.cta.sourcePath)).size >= 4)
  const allSources = combos.flatMap((c) => [c.hook.sourcePath, c.isi.sourcePath, c.cta.sourcePath])
  assert.ok(new Set(allSources).size >= 12)
})

test('batalkan proses panjang: hasil beres tersimpan, sisa belum diproses', () => {
  const progress = cancelledProgress('Transkrip ulang semua pakai Whisper medium', 33, 12, 11, 1)
  assert.equal(progress.state, 'cancelled')
  assert.equal(progress.done, 12)
  assert.equal(progress.ok, 11)
  const summary = cancelSummary('Transkrip ulang', 33, 12, 11, 1)
  assert.match(summary, /11 berhasil dan tersimpan/)
  assert.match(summary, /1 gagal/)
  assert.match(summary, /21 belum diproses/)
  assert.match(summary, /tidak diulang/)
})

test('video lengkap Hook+Isi+CTA jadi klip utuh dipendekin, kurang bagian baru kombinasi', () => {
  const piece = (id, source, role, start, end, score) => ({
    id, sourcePath: `/footage/${source}`, sourceName: source, role, start, end,
    text: id, reason: '', score, status: 'approved', cutPath: `/review/${id}.mp4`, captions: [],
  })
  const pieces = [
    // Lenora lengkap dalam satu video: utuh, Isi dipangkas ke target 30d.
    piece('lenora-hook', 'lenora.mp4', 'hook', 0, 4, 90),
    piece('lenora-isi', 'lenora.mp4', 'isi', 4, 44, 88),
    piece('lenora-cta', 'lenora.mp4', 'cta', 44, 48, 92),
    // Magie cuma Hook, Clara cuma Isi, Esther cuma CTA: baru digabung.
    piece('magie-hook', 'magie.mp4', 'hook', 0, 4, 99),
    piece('clara-isi', 'clara.mp4', 'isi', 0, 22, 99),
    piece('esther-cta', 'esther.mp4', 'cta', 0, 4, 99),
  ]
  const combos = buildCombinations(pieces, true, 5, 30)
  assert.equal(combos.length, 2)
  // Utuh diprioritaskan duluan walau skor kombinasi lebih tinggi.
  assert.equal(combos[0].kind, 'utuh')
  assert.equal(combos[0].hook.sourcePath, '/footage/lenora.mp4')
  assert.equal(combos[0].isi.sourcePath, '/footage/lenora.mp4')
  assert.equal(combos[0].cta.sourcePath, '/footage/lenora.mp4')
  assert.equal(combos[0].plannedDuration, 30)
  assert.equal(combos[0].plan[1].duration, 22)
  // Kombinasi hanya dari video kurang bagian, tidak memakai Lenora.
  assert.equal(combos[1].kind, 'kombinasi')
  assert.equal(combos[1].hook.id, 'magie-hook')
  assert.equal(combos[1].isi.id, 'clara-isi')
  assert.equal(combos[1].cta.id, 'esther-cta')
})

test('skor produk sama, Hook 3 detik, suara/gambar bersih', async () => {
  const { combinationScore, hookOpeningScore, pieceCleanScore, productMatchScore } =
    await import('../src/lib/campaignClipper.ts')
  const mk = (id, sourceName, role, score, extra = {}) => ({
    id, sourcePath: `/footage/${sourceName}`, sourceName, role,
    start: 0, end: 5, text: 'Stop jangan beli heels sebelum lihat ini',
    reason: '', score, status: 'approved', cutPath: `/review/${id}.mp4`,
    captions: [{ start: 0, end: 3, text: 'Stop jangan beli heels sebelum lihat ini' }],
    ...extra,
  })
  const hookLenora = mk('h1', 'alkamelia - lenora mauve.mov', 'hook', 80)
  const isiLenora = mk('i1', 'dindanawa - lenora black.mov', 'isi', 80)
  const isiMagie = mk('i2', 'alkamelia - magie black.mov', 'isi', 80)
  const ctaLenora = mk('c1', 'alkamelia - lenora cream.mov', 'cta', 80)
  // Warna beda produk sama = bonus; produk beda = penalti.
  assert.ok(productMatchScore({ hook: hookLenora, isi: isiLenora, cta: ctaLenora }) > 20)
  assert.ok(productMatchScore({ hook: hookLenora, isi: isiMagie, cta: null }) < 0)
  // Nama generik tidak dikarang jadi produk beda.
  const generic = mk('g1', 'IMG_0782.MOV', 'isi', 80)
  assert.equal(productMatchScore({ hook: hookLenora, isi: generic, cta: null }), 0)
  // Hook kuat langsung ngomong > hook jeda kosong dan kata lemah.
  const weakHook = mk('h2', 'alkamelia - lenora mauve.mov', 'hook', 80, {
    text: 'halo', captions: [{ start: 2, end: 3, text: 'halo' }],
  })
  assert.ok(hookOpeningScore(hookLenora) > hookOpeningScore(weakHook) + 10)
  // Suara jelas + gambar tajam menang; tanpa data netral.
  assert.ok(pieceCleanScore(mk('q1', 'a.mov', 'isi', 80, { quality: 95, sourceHeight: 1920 })) > 8)
  assert.ok(pieceCleanScore(mk('q2', 'a.mov', 'isi', 80, { quality: 40, sourceHeight: 480 })) < -8)
  assert.equal(pieceCleanScore(mk('q3', 'a.mov', 'isi', 80)), 0)
  // Quality terisi dari keyakinan kata Whisper.
  const segs = [{
    id: 's1', start: 0, end: 3, text: 'Stop lihat ini',
    words: [
      { word: 'Stop', start: 0, end: 1, probability: 0.9 },
      { word: 'lihat', start: 1, end: 2, probability: 0.8 },
      { word: 'ini', start: 2, end: 3, probability: 1 },
    ],
  }]
  const [piece] = piecesFromMarks('/footage/alkamelia - lenora mauve.mov', segs,
    [{ segmentId: 's1', role: 'hook', reason: '', score: 90 }], { sourceHeight: 1920 })
  assert.equal(piece.quality, 90)
  assert.equal(piece.sourceHeight, 1920)
  // Kombinasi produk sama menang walau skor peran sedikit lebih rendah.
  const pieces = [
    mk('hA', 'alkamelia - lenora mauve.mov', 'hook', 82),
    mk('iA', 'dindanawa - lenora black.mov', 'isi', 82),
    mk('hB', 'alkamelia - magie black.mov', 'hook', 88),
    mk('iB', 'dindanawa - clara cream.mov', 'isi', 88),
  ]
  const combos = buildCombinations(pieces, false, 1, 0)
  assert.equal(combos[0].hook.id, 'hA')
  assert.ok(combinationScore(combos[0]) > 82 + 82)
})

test('variasi render: tiap klip final beda crop/warna/caption/hook, tetap masuk akal', async () => {
  const { renderVariationFor, neutralVariation, hookOverlayText, variationSummary } =
    await import('../src/lib/campaignClipper.ts')
  const pieces = piecesFromMarks('/footage/clara.mp4', segments, localMarks(segments))
    .map((p) => ({ ...p, status: 'approved', cutPath: `/review/${p.role}.mp4` }))
  const combo = buildCombinations(pieces, true, 5, 30)[0]
  const variations = [0, 1, 2, 3, 4].map((i) => renderVariationFor(combo, i))
  // Preset berurutan selalu beda: zoom, posisi caption, teks hook.
  assert.equal(new Set(variations.map((v) => v.preset)).size, 5)
  assert.ok(new Set(variations.map((v) => v.zoom)).size >= 4)
  assert.equal(new Set(variations.map((v) => v.captionBottomPercent)).size, 5)
  assert.equal(new Set(variations.map((v) => v.hookText)).size, 5)
  // Tetap masuk akal: zoom kecil, warna geser dikit, caption di atas zona keranjang.
  for (const v of variations) {
    assert.ok(v.zoom >= 1 && v.zoom <= 1.08)
    assert.ok(Math.abs(v.cropX) <= 0.04 && Math.abs(v.cropY) <= 0.04)
    assert.ok(Math.abs(v.brightness) <= 0.03)
    assert.ok(v.contrast >= 0.95 && v.contrast <= 1.08)
    assert.ok(v.saturation >= 0.9 && v.saturation <= 1.15)
    assert.ok(Math.abs(v.hue) <= 3)
    assert.ok(v.captionBottomPercent >= 21 && v.captionBottomPercent <= 31)
    assert.ok(v.hookText.length <= 72)
  }
  // Judul cover dirumuskan, bukan potongan transkrip mentah.
  assert.match(hookOverlayText(combo.hook, 0, combo, 'Patris heels wanita'), /Jangan Beli|Clara/)
  assert.doesNotMatch(variations[1].hookText, /Stop jangan beli heels sebelum lihat ini/)
  // Deterministik (tersimpan per klip, preview = render) dan netral bila mati.
  assert.deepEqual(renderVariationFor(combo, 2), variations[2])
  assert.equal(neutralVariation(combo).zoom, 1)
  assert.match(variationSummary(variations[1]), /zoom 106%/)
})


test('judul cover layak dari isi hook/produk, bukan transkrip mentah', () => {
  const piece = (role, text, sourceName = 'kreator - clara heels hitam.mp4') => ({
    id: role, role, text, sourceName, sourcePath: `/footage/${sourceName}`,
    start: 0, end: 5, reason: '', score: 90, status: 'approved', captions: [],
  })
  // Kasus nyata user: sapaan basa-basi tidak boleh jadi judul.
  const hangout = {
    hook: piece('hook', 'Hi, hari ini aku mau head out sama teman aku'),
    isi: piece('isi', 'Heels ini clean simple tapi tetap elegan dan nyaman dipakai'),
    cta: piece('cta', 'Cek keranjang kuning ya'),
  }
  const titles = [0, 1, 2, 3].map((i) => coverTitleText(hangout, i, 'Patris heels wanita'))
  assert.ok(titles.every((t) => !/Hi, hari ini|head out sama/i.test(t)))
  assert.match(titles[0], /Hangout/)
  assert.ok(new Set(titles).size >= 3)
  // Fallback nama produk/campaign bila isi tidak memberi manfaat/occasion.
  const plain = {
    hook: piece('hook', 'Hai guys', 'kreator - rosalind cream.mp4'),
    isi: piece('isi', 'Ini warnanya krem', 'kreator - rosalind cream.mp4'),
    cta: null,
  }
  assert.match(coverTitleText(plain, 0, 'Patris heels wanita'), /Rosalind/)
  // Variasi simpanan lama (judul mentah) dirumuskan ulang saat dinormalisasi.
  const old = { ...renderVariationFor(hangout, 0, 'Patris heels wanita'), hookText: 'Hi, hari ini aku mau head out sama', hookTitleVersion: undefined }
  assert.doesNotMatch(normalizeVariation(old, hangout, 'Patris heels wanita').hookText, /head out sama/)
  assert.equal(normalizeVariation(old, hangout, 'Patris heels wanita').hookTitleVersion, 3)
})


test('judul cover spesifik beda per video, tidak generik sama semua', () => {
  const piece = (role, text, sourceName) => ({
    id: `${sourceName}-${role}`, role, text, sourceName, sourcePath: `/footage/${sourceName}`,
    start: 0, end: 5, reason: '', score: 90, status: 'approved', captions: [],
  })
  const combo = (id, sourceName, hook, isi, cta = 'Cek keranjang kuning ya') => ({
    id,
    hook: piece('hook', hook, sourceName),
    isi: piece('isi', isi, sourceName),
    cta: piece('cta', cta, sourceName),
  })
  const combos = [
    combo('c1', 'alkamelia - magie black.mov',
      'Hi hari ini aku mau head out sama teman aku',
      'Magie ini clean simple elegan, solnya empuk dan nyaman buat hangout'),
    combo('c2', 'hommegos - evelyn black (1).mov',
      'Heels buat kondangan yang nggak bikin pegel',
      'Evelyn hitam hak 5 cm, bantalan empuk, dipakai kondangan seharian tetap nyaman'),
    combo('c3', 'hommegos - evelyn black (2).mov',
      'Outfit kondangan makin manis pakai ini',
      'Evelyn hitam model slingback, talinya bisa diatur, look-nya classy'),
    combo('c4', 'delsieet tiktok - carisha hitam (1).mp4',
      'Menurut aku kalian wajib punya ini',
      'Carisha hitam sol karet anti slip, nggak licin dan nggak bikin lecet'),
    combo('c5', 'kreator - clara heels kondangan krem.mov',
      'Heels kondangan warna krem yang elegan',
      'Clara krem ringan, clean, cocok buat dress kondangan'),
    combo('c6', 'alkamelia - lenora mauve.mov',
      'Mules mauve buat kerja yang stylish',
      'Lenora mauve slip-on ringan, nyaman buat kerja dan acara'),
    combo('c7', 'dindanawa - rosalind cream.mov',
      'Rosalind cream buat lebaran',
      'Warnanya krem manis, empuk, cocok outfit lebaran'),
  ]
  const titles = uniqueCoverTitles(combos, 'Patris heels wanita')
  const values = combos.map((item) => titles.get(item.id))
  // Tidak ada yang generik dan tidak ada yang sama.
  assert.ok(values.every((title) => title !== 'Heels Nyaman'))
  assert.equal(new Set(values.map((title) => title.toLowerCase())).size, combos.length)
  // Tiap judul menyebut produk/warna/detail videonya sendiri.
  assert.match(values[0], /Magie|Hangout/)
  assert.match(values[1], /Evelyn/)
  assert.match(values[2], /Evelyn/)
  assert.notEqual(values[1], values[2])
  assert.match(values[3], /Carisha|Anti Licin/)
  assert.match(values[4], /Clara/)
  assert.match(values[5], /Lenora|Mules|Kerja/)
  assert.match(values[6], /Rosalind|Lebaran/)
  // Video yang persis sama pun dipaksa beda judul di daftar final.
  const dup = uniqueCoverTitles([combos[1], { ...combos[1], id: 'c2b' }], 'Patris heels wanita')
  assert.notEqual(dup.get('c2'), dup.get('c2b'))
  // Simpanan generik lama (versi 2 'Heels Nyaman') dirumuskan ulang.
  const old = { ...renderVariationFor(combos[1], 0, 'Patris heels wanita'), hookText: 'Heels Nyaman', hookTitleVersion: 2 }
  const fixed = normalizeVariation(old, combos[1], 'Patris heels wanita')
  assert.notEqual(fixed.hookText, 'Heels Nyaman')
  assert.equal(fixed.hookTitleVersion, 3)
})

test('cover otomatis: teks hook/judul tampil 2-3 detik pertama', async () => {
  const { hookTextSeconds } = await import('../src/lib/campaignClipper.ts')
  const pieces = piecesFromMarks('/footage/clara.mp4', segments, localMarks(segments))
    .map((p) => ({ ...p, status: 'approved', cutPath: `/review/${p.role}.mp4` }))
  const combo = buildCombinations(pieces, true, 5, 30)[0]
  // Hook 3 detik -> teks cover 3 detik.
  assert.equal(hookTextSeconds(combo), 3)
  // Hook pendek tetap minimal 2 detik, hook panjang maksimal 3 detik.
  assert.equal(hookTextSeconds({ ...combo, plan: [{ piece: combo.hook, duration: 1 }] }), 2)
  assert.equal(hookTextSeconds({ ...combo, plan: [{ piece: combo.hook, duration: 9 }] }), 3)
})


test('kotak hook ala Canva: baris mengikuti panjang kalimat, warna beda tiap klip', () => {
  assert.deepEqual(hookBoxLines('Stop jangan beli heels sebelum lihat ini'),
    ['Stop jangan beli heels', 'sebelum lihat ini'])
  assert.deepEqual(hookBoxLines('Heels nyaman!'), ['Heels nyaman!'])
  assert.deepEqual(hookBoxLines(''), [])
  const combo = { hook: { text: 'Stop jangan beli heels sebelum lihat ini' } }
  const boxes = [0, 1, 2, 3].map((i) => renderVariationFor(combo, i).hookBoxColor)
  assert.equal(new Set(boxes).size, 4)
  for (let i = 0; i < 8; i++) {
    const v = renderVariationFor(combo, i)
    assert.match(v.hookBoxColor, /^#[0-9a-f]{6}$/)
    assert.notEqual(v.hookBoxColor, v.hookTextColor)
  }
  // Variasi tersimpan lama tanpa warna kotak diisi dari preset.
  const old = { ...renderVariationFor(combo, 2), hookBoxColor: undefined, hookTextColor: undefined }
  const fixed = normalizeVariation(old)
  assert.equal(fixed.hookBoxColor, renderVariationFor(combo, 2).hookBoxColor)
  assert.equal(fixed.hookTextColor, renderVariationFor(combo, 2).hookTextColor)
})

test('musik latar: bawaan volume 12% + fade, pilihan tersimpan aman', () => {
  assert.deepEqual(defaultCampaignMusic(), { path: '', volumePercent: 12, fadeSeconds: 1 })
  assert.deepEqual(normalizeCampaignMusic(), defaultCampaignMusic())
  assert.deepEqual(normalizeCampaignMusic({ path: 'F:\\musik\\lagu.mp3' }),
    { path: 'F:\\musik\\lagu.mp3', volumePercent: 12, fadeSeconds: 1 })
  // Nilai lebay/rusak dijepit agar musik tidak menutup suara orangnya.
  assert.deepEqual(normalizeCampaignMusic({ path: '/musik/lagu.mp3', volumePercent: 100, fadeSeconds: 99 }),
    { path: '/musik/lagu.mp3', volumePercent: 50, fadeSeconds: 3 })
  assert.deepEqual(normalizeCampaignMusic({ volumePercent: 'ngaco', fadeSeconds: -2 }),
    { path: '', volumePercent: 12, fadeSeconds: 0 })
  assert.equal(campaignMusicSummary(defaultCampaignMusic()), 'Tanpa musik latar')
  assert.match(campaignMusicSummary({ path: 'F:\\musik\\lagu.mp3', volumePercent: 12, fadeSeconds: 1 }),
    /Musik latar: lagu\.mp3 · volume 12% · fade 1 detik/)
})

test('proyek baru/bersihkan: state campaign kosong dari nol', () => {
  const fresh = freshCampaignProject()
  assert.equal(fresh.campaignName, '')
  assert.deepEqual(fresh.sourceFiles, [])
  assert.equal(fresh.reviewDir, '')
  assert.equal(fresh.outputDir, '')
  assert.equal(fresh.hashtags, '')
  assert.equal(fresh.tag, '')
  assert.deepEqual(fresh.captionByRole, { hook: true, isi: true, cta: true })
  assert.equal(fresh.maxFinals, 5)
  assert.equal(fresh.targetDuration, 30)
  assert.deepEqual(fresh.renderVariations, {})
  assert.equal(fresh.music.path, '')
  assert.deepEqual(fresh.pieces, [])
  assert.deepEqual(fresh.transcripts, {})
  assert.deepEqual(fresh.segments, [])
  assert.deepEqual(fresh.proposals, {})
  assert.deepEqual(fresh.status, {})
  assert.deepEqual(fresh.renderQueue, [])
  assert.deepEqual(fresh.transcriptAiFixed, {})
  // Tiap panggilan objek baru: mengubah satu tidak mengotori berikutnya.
  fresh.sourceFiles.push('/footage/clara.mp4')
  fresh.transcripts['/footage/clara.mp4'] = segments
  assert.deepEqual(freshCampaignProject().sourceFiles, [])
  assert.deepEqual(freshCampaignProject().transcripts, {})
})
