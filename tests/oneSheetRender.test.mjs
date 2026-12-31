import assert from 'node:assert/strict'
import test from 'node:test'
import { oneSheetRenderRequest } from '../src/lib/oneSheet.ts'
import { createOneSheetProject, loadVideo } from '../src/lib/oneSheetProject.ts'

test('payload render membawa folder tujuan pilihan pengguna', () => {
  const project = loadVideo(createOneSheetProject(), 'F:/bahan/produk.mp4', 'produk.mp4', 22)
  const request = oneSheetRenderRequest(project, '  F:\\Production_ID  ')
  assert.equal(request.outputRoot, 'F:\\Production_ID')
  assert.equal(request.segments.length, 1)
})

test('payload render tanpa pilihan memakai folder aktif backend', () => {
  const project = loadVideo(createOneSheetProject(), 'F:/bahan/produk.mp4', 'produk.mp4', 22)
  assert.equal(oneSheetRenderRequest(project).outputRoot, '')
})
