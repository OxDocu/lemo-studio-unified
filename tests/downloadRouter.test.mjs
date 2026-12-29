import assert from 'node:assert/strict'
import test from 'node:test'
import { detectDownloadLink } from '../src/lib/downloadRouter.ts'

test('router link mengenali folder Zodia, platform, file langsung, halaman web', () => {
  assert.equal(
    detectDownloadLink('https://zodia.mybati.co.id/index.php/s/2rHzSek2fR3pez5')?.kind,
    'folder-publik',
  )
  assert.equal(detectDownloadLink('https://www.youtube.com/watch?v=abc')?.kind, 'platform')
  assert.equal(detectDownloadLink('https://www.tiktok.com/@x/video/1')?.kind, 'platform')
  assert.equal(detectDownloadLink('https://cdn.example.com/video.mp4?token=1')?.kind, 'file-langsung')
  assert.equal(detectDownloadLink('https://example.com/campaign')?.kind, 'halaman-web')
  assert.equal(detectDownloadLink('bukan link')?.kind, 'tidak-valid')
})
