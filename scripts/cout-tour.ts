/**
 * Mesure du coût d'un tour, appel par appel (arbitre, narrateur, contrôle…).
 * Usage : npx tsx scripts/cout-tour.ts [--tours 5] [--narrateur claude-haiku-5-5] [--cache 5m|1h] [--reflexion oui|non] [--texte oui] [--souvenirs oui]
 * Coût : celui des tours joués (quelques centimes).
 */
import { arg, loadWorld, makeDeps } from './lib'
import { buildCharacter, CLASSES, standardArray } from '../src/engine/content'
import { newCampaign, snapshot } from '../src/engine/campaign'
import { openingScene, prepareDirector, prepareTurn, resolveTurn, rollFor } from '../src/game/turn'
import { usageProbe } from '../src/ai/client'
import type { Usage } from '../src/ai/client'

const ACTIONS = [
  'Je m’approche du comptoir et je demande à l’aubergiste ce qui se dit en ville.',
  'J’observe discrètement les clients de la salle.',
  'Je sors et je me dirige vers la Fonderie.',
  'J’examine la porte de la Fonderie à la recherche de traces.',
  'Je force la porte avec mon épaule.',
  'J’entre et j’écoute dans le noir.',
  'J’allume une torche et je fouille la première pièce.',
  'Je monte à l’étage en faisant le moins de bruit possible.',
]

async function main() {
  const n = Number(arg('tours', '5'))
  const world = loadWorld(arg('monde', 'src/worlds/sombrecloche'))
  const cls = CLASSES[0]
  const camp = newCampaign(buildCharacter({ name: 'Edric Brisefer', appearance: 'Grand, barbe noire.', className: cls.name, background: 'Soldat déserteur', abilities: standardArray(cls) }), world, 'ville:sombrecloche')
  const narr = arg('narrateur', '')
  const cache = arg('cache', '')
  const reflexion = arg('reflexion', '')
  const deps = makeDeps(camp, world, {
    ...(narr ? { narratorModel: narr } : {}),
    ...(cache === '5m' || cache === '1h' ? { cacheTtl: cache } : {}),
    ...(reflexion ? { narratorThinking: reflexion === 'oui' } : {}),
  })
  let phase = 'préparation'
  deps.onPhase = (p) => (phase = p.replace(/…$/, ''))
  const rows = new Map<string, { calls: number; u: Usage; model: string }>()
  usageProbe.on = (model, u) => {
    const r = rows.get(phase) ?? { calls: 0, u: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, usd: 0 }, model }
    r.calls++
    for (const k of Object.keys(u) as (keyof Usage)[]) r.u[k] += u[k]
    rows.set(phase, r)
  }
  await prepareDirector(deps, true)
  await openingScene(deps)
  const perTurn: number[] = []
  let words = 0
  for (let i = 0; i < n; i++) {
    const before = snapshot(camp)
    const c0 = camp.cost.usd
    const prep = await prepareTurn(deps, ACTIONS[i % ACTIONS.length], 'libre')
    if (prep.kind !== 'pret') {
      console.log(`tour ${i + 1} : ${prep.kind}`)
      continue
    }
    const roll = prep.roll ? rollFor(deps, prep.roll) : undefined
    const t = await resolveTurn(deps, prep, roll, before)
    words += t.narration.split(/\s+/).length
    perTurn.push(camp.cost.usd - c0)
    console.log(`tour ${t.n} : ${(camp.cost.usd - c0).toFixed(4)} $ · ${t.narration.split(/\s+/).length} mots${t.checkAlerts?.length ? ` · alertes : ${t.checkAlerts.join(' | ')}` : ''}`)
    if (arg('texte', '') === 'oui') console.log(`   ${t.narration.replace(/\n+/g, '\n   ')}\n`)
  }
  console.log('\nPhase                              appels  entrée  cache lu  cache écrit  sortie     $')
  for (const [p, r] of rows) console.log(`${p.padEnd(34)} ${String(r.calls).padStart(6)} ${String(r.u.input).padStart(7)} ${String(r.u.cacheRead).padStart(9)} ${String(r.u.cacheWrite).padStart(12)} ${String(r.u.output).padStart(7)} ${r.u.usd.toFixed(4).padStart(7)}`)
  if (arg('souvenirs', '') === 'oui') {
    console.log('\nSouvenirs enregistrés :')
    for (const m of camp.state.memories) console.log(`  (tour ${m.turn}) ${m.text} [${m.entities.join(', ')}]`)
    console.log(`Tournures : ${camp.state.recentPhrases.join(' | ')}`)
  }
  const avg = perTurn.reduce((a, b) => a + b, 0) / Math.max(1, perTurn.length)
  console.log(`\nMoyenne par tour (hors ouverture) : ${avg.toFixed(4)} $ · ${Math.round(words / Math.max(1, perTurn.length))} mots de narration par tour`)
}

void main()
