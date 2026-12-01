// Génère les icônes PNG de la PWA (d20 ambre sur fond bois) sans dépendance.
import { deflateSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'

function png(size, draw) {
  const S = 4 // suréchantillonnage pour l'anticrénelage
  const N = size * S
  const px = new Float32Array(N * N * 4)
  draw({ N, set: (x, y, r, g, b) => { if (x < 0 || y < 0 || x >= N || y >= N) return; const i = (y * N + x) * 4; px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255 } })
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    for (let x = 0; x < size; x++) {
      const acc = [0, 0, 0, 0]
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) { const i = ((y * S + sy) * N + x * S + sx) * 4; for (let c = 0; c < 4; c++) acc[c] += px[i + c] }
      for (let c = 0; c < 4; c++) raw[y * (size * 4 + 1) + 1 + x * 4 + c] = Math.round(acc[c] / (S * S))
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]) }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

function drawIcon({ N, set }, maskable) {
  const bg = [27, 21, 16], amber = [226, 165, 74]
  const pad = maskable ? 0 : 0.04
  const R = N * 0.22
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const m = N * pad, w = N - 2 * m
    const dx = Math.max(m + R - x, 0, x - (m + w - R)), dy = Math.max(m + R - y, 0, y - (m + w - R))
    if (maskable || (x >= m && y >= m && x < m + w && y < m + w && dx * dx + dy * dy <= R * R)) set(x, y, ...bg)
  }
  const k = maskable ? 0.72 : 1 // zone de sécurité des icônes « maskable »
  const P = (x, y) => [N / 2 + (x - 50) * (N / 100) * k, N / 2 + (y - 50) * (N / 100) * k]
  const line = (a, b, wpx) => {
    const [x0, y0] = P(...a), [x1, y1] = P(...b)
    const len = Math.hypot(x1 - x0, y1 - y0)
    for (let t = 0; t <= len; t += 0.5) {
      const cx = x0 + ((x1 - x0) * t) / len, cy = y0 + ((y1 - y0) * t) / len
      for (let yy = -wpx; yy <= wpx; yy++) for (let xx = -wpx; xx <= wpx; xx++) if (xx * xx + yy * yy <= wpx * wpx) set(Math.round(cx + xx), Math.round(cy + yy), ...amber)
    }
  }
  const W = Math.max(2, Math.round(N * 0.02 * k))
  const hex = [[50, 12], [83, 31], [83, 69], [50, 88], [17, 69], [17, 31]]
  hex.forEach((p, i) => line(p, hex[(i + 1) % 6], W))
  const tri = [[50, 30], [69, 62], [31, 62]]
  tri.forEach((p, i) => line(p, tri[(i + 1) % 3], W))
  for (const [a, b] of [[[50, 12], [50, 30]], [[83, 31], [69, 62]], [[83, 69], [69, 62]], [[50, 88], [69, 62]], [[50, 88], [31, 62]], [[17, 69], [31, 62]], [[17, 31], [31, 62]], [[17, 31], [50, 30]], [[83, 31], [50, 30]]]) line(a, b, W)
}

writeFileSync('public/icon-192.png', png(192, (c) => drawIcon(c, false)))
writeFileSync('public/icon-512.png', png(512, (c) => drawIcon(c, false)))
writeFileSync('public/icon-maskable-512.png', png(512, (c) => drawIcon(c, true)))
console.log('Icônes générées.')
