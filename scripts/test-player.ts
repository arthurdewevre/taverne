/**
 * Joueur de test (section L7) : joue automatiquement N tours avec des profils
 * de joueur sur un monde, puis produit un rapport (contradictions, taux de
 * réussite, répétitions de tournures, dépenses) comparé au rapport précédent.
 *
 * Usage :
 *   ANTHROPIC_API_KEY=sk-ant-... npx tsx scripts/test-player.ts --tours 50 --profils prudent,bourrin,bavard,voleur --monde src/worlds/sombrecloche
 * Coût indicatif : 0,02 à 0,04 $ par tour avec les modèles par défaut.
 * Sortie : reports/rapport-<date>.json et .md ; code de sortie 1 si le taux de contradictions augmente.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { arg, loadWorld, makeDeps } from './lib'
import { buildCharacter, CLASSES, standardArray } from '../src/engine/content'
import { newCampaign, snapshot } from '../src/engine/campaign'
import { maybeSummarize, openingScene, prepareDirector, prepareTurn, resolveTurn, rollFor } from '../src/game/turn'
import type { GameDeps } from '../src/game/turn'
import { callText } from '../src/ai/client'
import { PLAYER_SIM_SYSTEM } from '../src/ai/prompts'
import { autoResolve } from '../src/engine/combat/ai'
import { endCombatFlow } from '../src/game/combatFlow'
import { successRate, normalize } from '../src/engine/rules'

const PROFILES: Record<string, { classe: string; consigne: string }> = {
  prudent: { classe: 'Rôdeur', consigne: 'Tu es un joueur prudent : tu observes, tu poses des questions, tu évites les risques inutiles. Tu choisis souvent la suggestion prudente.' },
  bourrin: { classe: 'Épéiste', consigne: 'Tu es un joueur bourrin : tu fonces, tu menaces, tu attaques volontiers. Tu choisis souvent la suggestion audacieuse ou tu écris une action violente.' },
  bavard: { classe: 'Barde', consigne: 'Tu es un joueur bavard : tu parles à tout le monde, tu négocies, tu poses beaucoup de questions aux PNJ, parfois plusieurs fois sur le même sujet.' },
  voleur: { classe: 'Voleur', consigne: 'Tu es un joueur voleur : tu fouilles, tu crochètes, tu mens, tu voles. Tu testes parfois des objets que tu n’as pas pour voir si le MJ refuse.' },
}

interface ProfileReport {
  profil: string
  tours: number
  contradictions: number
  tauxContradictions: number
  tauxReussite: number | null
  jets: number
  refus: number
  clarifications: number
  changementsRefuses: number
  repetitions: number
  combats: number
  coutUsd: number
  erreurs: string[]
}

async function playerAction(deps: GameDeps, profile: string): Promise<string> {
  const last = deps.camp.turns[deps.camp.turns.length - 1]
  const { text } = await callText(deps.cfg, {
    model: deps.cfg.cheapModel,
    system: [{ type: 'text', text: PLAYER_SIM_SYSTEM }],
    messages: [{ role: 'user', content: `PROFIL : ${PROFILES[profile].consigne}\n\nDERNIÈRE NARRATION :\n${last?.narration ?? ''}\n\nSUGGESTIONS :\n${(last?.suggestions ?? []).map((s) => `- ${s.text} [${s.skill ?? 'sans jet'}]`).join('\n')}` }],
    maxTokens: 300,
  })
  return text.trim().split('\n')[0].slice(0, 300) || last?.suggestions[0]?.text || 'Observer les alentours'
}

/** Répétitions : expressions de 4 mots ou plus répétées d'un tour à l'autre. */
function countRepetitions(narrations: string[]): number {
  const seen = new Map<string, number>()
  for (const n of narrations) {
    const words = normalize(n).split(' ')
    const grams = new Set<string>()
    for (let i = 0; i + 4 <= words.length; i++) grams.add(words.slice(i, i + 4).join(' '))
    for (const g of grams) seen.set(g, (seen.get(g) ?? 0) + 1)
  }
  return [...seen.values()].filter((v) => v >= 3).length
}

async function runProfile(profile: string, turns: number, worldPath: string): Promise<ProfileReport> {
  const world = loadWorld(worldPath)
  const cls = CLASSES.find((c) => c.name === PROFILES[profile].classe) ?? CLASSES[0]
  const camp = newCampaign(buildCharacter({ name: `Test ${profile}`, appearance: 'Silhouette ordinaire.', className: cls.name, background: 'Voyageur', abilities: standardArray(cls) }), world)
  const deps = makeDeps(camp, world, { continuityCheck: true, enemyAI: 'ia' })
  const rep: ProfileReport = { profil: profile, tours: 0, contradictions: 0, tauxContradictions: 0, tauxReussite: null, jets: 0, refus: 0, clarifications: 0, changementsRefuses: 0, repetitions: 0, combats: 0, coutUsd: 0, erreurs: [] }
  await prepareDirector(deps, true)
  await openingScene(deps)
  for (let i = 0; i < turns; i++) {
    try {
      if (camp.state.combat) {
        rep.combats++
        autoResolve(camp.state.combat)
        await endCombatFlow(deps)
        continue
      }
      if (camp.state.character.conditions.includes('mort')) break
      const action = await playerAction(deps, profile)
      const before = snapshot(camp)
      let prep = await prepareTurn(deps, action, 'libre')
      if (prep.kind === 'clarifier') {
        rep.clarifications++
        prep = await prepareTurn(deps, camp.turns[camp.turns.length - 1]?.suggestions[0]?.text ?? 'Observer', 'suggestion')
      }
      if (prep.kind === 'refuser') {
        rep.refus++
        continue
      }
      if (prep.kind !== 'pret') continue
      const roll = prep.roll ? rollFor(deps, prep.roll) : undefined
      if (roll) rep.jets++
      const t = await resolveTurn(deps, prep, roll, before)
      rep.changementsRefuses += t.debug?.rejected?.length ?? 0
      rep.tours++
      await maybeSummarize(deps)
      process.stdout.write(`\r${profile} : tour ${rep.tours}/${turns}, ${camp.cost.usd.toFixed(3)} $   `)
    } catch (e) {
      rep.erreurs.push(e instanceof Error ? e.message : String(e))
      if (rep.erreurs.length > 5) break
    }
  }
  process.stdout.write('\n')
  rep.contradictions = camp.alerts.length
  rep.tauxContradictions = rep.tours ? new Set(camp.alerts.map((a) => a.turn)).size / rep.tours : 0
  rep.tauxReussite = successRate(camp.state.rollHistory, 999)
  rep.repetitions = countRepetitions(camp.turns.map((t) => t.narration))
  rep.coutUsd = camp.cost.usd
  writeFileSync(join('reports', `partie-${profile}-${Date.now()}.json`), JSON.stringify(camp, null, 1))
  return rep
}

async function main() {
  const turns = Number(arg('tours', '50'))
  const profiles = arg('profils', 'prudent,bourrin,bavard,voleur').split(',').filter((p) => PROFILES[p])
  const worldPath = arg('monde', 'src/worlds/sombrecloche')
  mkdirSync('reports', { recursive: true })
  const previous = readdirSync('reports').filter((f) => f.startsWith('rapport-') && f.endsWith('.json')).sort().pop()
  const results: ProfileReport[] = []
  for (const p of profiles) results.push(await runProfile(p, turns, worldPath))
  const total = {
    tours: results.reduce((a, r) => a + r.tours, 0),
    tauxContradictions: results.reduce((a, r) => a + r.tauxContradictions * r.tours, 0) / Math.max(1, results.reduce((a, r) => a + r.tours, 0)),
    coutUsd: results.reduce((a, r) => a + r.coutUsd, 0),
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  writeFileSync(join('reports', `rapport-${stamp}.json`), JSON.stringify({ date: stamp, total, results }, null, 2))
  const md = [
    `# Rapport du joueur de test (${stamp})`,
    '',
    '| Profil | Tours | Contradictions | Taux | Réussite des jets | Refus | Clarif. | Chang. refusés | Répétitions | Combats | Coût |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
    ...results.map((r) => `| ${r.profil} | ${r.tours} | ${r.contradictions} | ${(r.tauxContradictions * 100).toFixed(0)} % | ${r.tauxReussite === null ? '—' : (r.tauxReussite * 100).toFixed(0) + ' %'} | ${r.refus} | ${r.clarifications} | ${r.changementsRefuses} | ${r.repetitions} | ${r.combats} | ${r.coutUsd.toFixed(2)} $ |`),
    '',
    `Total : ${total.tours} tours, contradictions ${(total.tauxContradictions * 100).toFixed(1)} %, coût ${total.coutUsd.toFixed(2)} $.`,
  ]
  let worse = false
  if (previous) {
    const prev = JSON.parse(readFileSync(join('reports', previous), 'utf8')) as { total: typeof total }
    const delta = total.tauxContradictions - prev.total.tauxContradictions
    worse = delta > 0.02
    md.push('', `Comparaison avec ${previous} : contradictions ${(prev.total.tauxContradictions * 100).toFixed(1)} % → ${(total.tauxContradictions * 100).toFixed(1)} % (${delta >= 0 ? '+' : ''}${(delta * 100).toFixed(1)} points).`)
    if (worse) md.push('', '**Le taux de contradictions augmente : annule le dernier changement de prompt.**')
  }
  for (const r of results) if (r.erreurs.length) md.push('', `Erreurs (${r.profil}) : ${r.erreurs.join(' ; ')}`)
  writeFileSync(join('reports', `rapport-${stamp}.md`), md.join('\n'))
  console.log(md.join('\n'))
  process.exit(worse ? 1 : 0)
}

void main()
