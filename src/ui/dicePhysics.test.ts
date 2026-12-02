import { describe, expect, it } from 'vitest'
import { FACE_CENTERS, FACES, qRotate, randomQuat, simulate, VERTS } from './dicePhysics'
import { seededRng } from '../engine/dice'

describe('physique du d20', () => {
  it('a 20 faces et 12 sommets', () => {
    expect(FACES.length).toBe(20)
    expect(VERTS.length).toBe(12)
  })

  it('finit à plat sur une face, dans la piste, en moins de 4 s', () => {
    const rnd = seededRng(42)
    const box = { hx: 9, hy: 5 }
    const counts = new Array(20).fill(0)
    let maxFrames = 0
    let totalFrames = 0
    for (let n = 0; n < 200; n++) {
      const a = rnd() * Math.PI * 2
      const sp = 16 + rnd() * 26
      const run = simulate(box, [0, 0, 2.5], [Math.cos(a) * sp, Math.sin(a) * sp, 6], randomQuat(rnd), [rnd() * 40 - 20, rnd() * 40 - 20, rnd() * 20 - 10])
      const last = run.frames[run.frames.length - 1]
      // Face du dessus bien horizontale
      const c = qRotate(last.q, FACE_CENTERS[run.top])
      expect(c[2] / Math.hypot(...c)).toBeGreaterThan(0.999)
      // Dans la piste, posé sur le tapis
      for (const f of run.frames) {
        expect(Math.abs(f.p[0])).toBeLessThan(box.hx + 0.2)
        expect(Math.abs(f.p[1])).toBeLessThan(box.hy + 0.2)
      }
      expect(last.p[2]).toBeGreaterThan(0.5)
      expect(last.p[2]).toBeLessThan(1)
      counts[run.top]++
      maxFrames = Math.max(maxFrames, run.frames.length)
      totalFrames += run.frames.length
      expect(run.hits.length).toBeGreaterThan(0)
    }
    expect(maxFrames).toBeLessThan(3.5 * 60 + 20)
    // Toutes les faces sortent (pas de face « collante »)
    expect(counts.filter((x) => x > 0).length).toBeGreaterThanOrEqual(17)
    console.log(`durée moyenne : ${(totalFrames / 200 / 60).toFixed(2)} s, max ${(maxFrames / 60).toFixed(2)} s`)
  })
})
