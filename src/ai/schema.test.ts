import { describe, expect, it } from 'vitest'
import { toolSchema } from './client'
import { ArbiterSchema, TurnEndSchema, CheckSchema, ReviewSchema } from '../engine/schemas'

/** Vérifie que tous les objets sont fermés et que toutes leurs propriétés sont requises (mode strict). */
function strictOk(node: unknown, path = '$'): string[] {
  const errs: string[] = []
  if (!node || typeof node !== 'object') return errs
  const o = node as Record<string, unknown>
  if (o.type === 'object') {
    if (o.additionalProperties !== false) errs.push(`${path} : additionalProperties ≠ false`)
    const props = Object.keys((o.properties as object) ?? {})
    const req = (o.required as string[]) ?? []
    for (const p of props) if (!req.includes(p)) errs.push(`${path}.${p} non requis`)
  }
  for (const [k, v] of Object.entries(o)) {
    if (Array.isArray(v)) v.forEach((x, i) => errs.push(...strictOk(x, `${path}.${k}[${i}]`)))
    else if (typeof v === 'object') errs.push(...strictOk(v, `${path}.${k}`))
  }
  return errs
}

describe('schémas des sorties IA', () => {
  it('sont compatibles avec le mode strict', () => {
    for (const s of [ArbiterSchema, TurnEndSchema, CheckSchema, ReviewSchema]) {
      const js = toolSchema(s)
      expect(strictOk(js)).toEqual([])
      expect(JSON.stringify(js)).not.toContain('$schema')
    }
  })
})
