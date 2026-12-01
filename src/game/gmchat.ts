/**
 * Onglet « Maître du jeu » : chat HORS FICTION, gratuit en tours (il n'avance
 * pas le compteur). Le MJ dispose d'outils pour corriger l'état ; chaque outil
 * est exécuté par l'app, avec les mêmes contrôles que le reste du jeu.
 */
import type Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import type { BetaMessageParam } from '../ai/client'
import { callText, toolSchema } from '../ai/client'
import { GM_CHAT_SYSTEM } from '../ai/prompts'
import type { GameDeps } from './turn'
import { characterSheet } from '../engine/context'
import { ATTITUDES } from '../engine/types'
import type { Attitude } from '../engine/types'
import { applyChanges, ensureNpc, itemFromSpec, worldItemSpec } from '../engine/state'
import { SPELLS } from '../engine/content'
import { uid } from '../engine/dice'
import { revealedSet } from '../engine/campaign'
import { normalize } from '../engine/rules'

const T = {
  souvenir: z.object({ action: z.enum(['ajouter', 'modifier', 'supprimer']), id: z.string().nullable(), texte: z.string().nullable(), mots_cles: z.array(z.string()) }),
  personnage: z.object({ champ: z.enum(['pv', 'pv_max', 'pm', 'pm_max', 'argent', 'niveau', 'xp', 'FOR', 'DEX', 'CON', 'INT', 'SAG', 'CHA', 'nom', 'apparence', 'historique', 'provisions', 'lumiere', 'munitions', 'fatigue']), valeur: z.string() }),
  objet: z.object({ action: z.enum(['ajouter', 'retirer']), id: z.string().nullable(), world_id: z.string().nullable(), nom: z.string().nullable(), categorie: z.enum(['arme', 'armure', 'bijou', 'outil', 'consommable', 'relique', 'munition', 'divers']).nullable(), degats: z.string().nullable(), quantite: z.number() }),
  sort: z.object({ action: z.enum(['ajouter', 'retirer']), sort_id: z.string() }),
  quete: z.object({ action: z.enum(['ajouter', 'terminer', 'echouer', 'relancer', 'modifier', 'abandonner']), id: z.string().nullable(), world_id: z.string().nullable(), nom: z.string().nullable(), objectif: z.string().nullable() }),
  pnj: z.object({ action: z.enum(['ajouter_figurant', 'modifier', 'fusionner', 'attitude', 'groupe_ajouter', 'groupe_retirer', 'supprimer', 'statut']), id: z.string(), cible_id: z.string().nullable(), nom: z.string().nullable(), attitude: z.string().nullable(), notes: z.string().nullable(), statut: z.enum(['vivant', 'blessé', 'mort', 'parti']).nullable() }),
  reecrire_tour: z.object({ tour: z.number(), texte: z.string() }),
}

const TOOLS: Anthropic.Beta.BetaTool[] = [
  { name: 'souvenir', description: 'Ajouter, modifier ou supprimer un souvenir (mémoire longue de la campagne).', input_schema: toolSchema(T.souvenir), strict: true },
  { name: 'personnage', description: 'Modifier une donnée du personnage (PV, argent, caractéristique, ressources…).', input_schema: toolSchema(T.personnage), strict: true },
  { name: 'objet', description: 'Ajouter ou retirer un objet de l’inventaire. Pour un objet de la bible, donner world_id (objet:…).', input_schema: toolSchema(T.objet), strict: true },
  { name: 'sort', description: `Ajouter ou retirer un sort du grimoire. Sorts disponibles : ${SPELLS.map((s) => `${s.id} (${s.name})`).join(', ')}`, input_schema: toolSchema(T.sort), strict: true },
  { name: 'quete', description: 'Gérer les quêtes : ajouter (de préférence depuis la bible, world_id quete:…), terminer, échouer, relancer, modifier, abandonner.', input_schema: toolSchema(T.quete), strict: true },
  { name: 'pnj', description: 'Gérer PNJ et monstres : ajouter un figurant (id figurant:…), modifier (notes, nom), fusionner deux fiches (cible_id absorbée dans id), changer l’attitude, ajouter ou retirer du groupe, changer le statut, supprimer.', input_schema: toolSchema(T.pnj), strict: true },
  { name: 'reecrire_tour', description: 'Remplacer la narration d’un tour passé (réécrire l’histoire).', input_schema: toolSchema(T.reecrire_tour), strict: true },
]

function exec(deps: GameDeps, name: string, input: unknown): string {
  const st = deps.camp.state
  const c = st.character
  const ctx = { world: deps.world, turn: deps.camp.turnCount, additionMode: deps.settings.additionMode, revealed: revealedSet(deps.camp) }
  switch (name) {
    case 'souvenir': {
      const a = T.souvenir.parse(input)
      if (a.action === 'ajouter' && a.texte) {
        st.memories.push({ id: uid('mem-'), turn: deps.camp.turnCount, text: a.texte, keywords: a.mots_cles, entities: [], manual: true, scope: 'campagne' })
        return 'Souvenir ajouté.'
      }
      const m = st.memories.find((x) => x.id === a.id)
      if (!m) return `Souvenir introuvable : ${a.id}`
      if (a.action === 'supprimer') {
        st.memories = st.memories.filter((x) => x !== m)
        return 'Souvenir supprimé.'
      }
      if (a.texte) m.text = a.texte
      if (a.mots_cles.length) m.keywords = a.mots_cles
      m.conflict = undefined
      return 'Souvenir modifié.'
    }
    case 'personnage': {
      const a = T.personnage.parse(input)
      const n = parseInt(a.valeur, 10)
      const num = (f: (v: number) => void) => (Number.isFinite(n) ? (f(n), `${a.champ} = ${n}`) : 'Valeur numérique attendue')
      switch (a.champ) {
        case 'pv':
          return num((v) => (c.hp = Math.max(0, Math.min(c.maxHp, v))))
        case 'pv_max':
          return num((v) => ((c.maxHp = Math.max(1, v)), (c.hp = Math.min(c.hp, c.maxHp))))
        case 'pm':
          return num((v) => (c.mp = Math.max(0, Math.min(c.maxMp, v))))
        case 'pm_max':
          return num((v) => (c.maxMp = Math.max(0, v)))
        case 'argent':
          return num((v) => (c.money = Math.max(0, v)))
        case 'niveau':
          return num((v) => (c.level = Math.max(1, Math.min(20, v))))
        case 'xp':
          return num((v) => (c.xp = Math.max(0, v)))
        case 'provisions':
          return num((v) => (c.resources.provisions = Math.max(0, v)))
        case 'lumiere':
          return num((v) => (c.resources.light = Math.max(0, v)))
        case 'munitions':
          return num((v) => (c.resources.ammo = Math.max(0, v)))
        case 'fatigue':
          return num((v) => (c.resources.fatigue = Math.max(0, Math.min(5, v))))
        case 'nom':
          c.name = a.valeur
          return 'Nom modifié.'
        case 'apparence':
          c.appearance = a.valeur
          return 'Apparence modifiée.'
        case 'historique':
          c.background = a.valeur
          return 'Historique modifié.'
        default:
          return num((v) => (c.abilities[a.champ as 'FOR'] = Math.max(1, Math.min(20, v))))
      }
    }
    case 'objet': {
      const a = T.objet.parse(input)
      if (a.action === 'retirer') {
        const r = applyChanges(st, [{ op: 'objet_perdu', target: a.id ?? a.nom, amount: a.quantite || 1, text: 'retiré', raison: null, item: null }], ctx)
        return r.applied.length ? 'Objet retiré.' : r.rejected.join(' ; ')
      }
      if (a.world_id && deps.world.entries[a.world_id]) {
        c.inventory.push(itemFromSpec(worldItemSpec(deps.world.entries[a.world_id]), a.quantite || 1))
        return `Ajouté : ${deps.world.entries[a.world_id].name}`
      }
      if (!a.nom) return 'Nom requis'
      c.inventory.push(itemFromSpec({ name: a.nom, category: a.categorie ?? 'divers', rarity: 'basique', kind: null, value: 1, damage: a.degats, ac_bonus: null, bonus_skill: null, bonus_value: null, drawback: null, description: null, world_id: null }, a.quantite || 1))
      return `Ajouté : ${a.nom}`
    }
    case 'sort': {
      const a = T.sort.parse(input)
      const sp = SPELLS.find((s) => s.id === a.sort_id)
      if (!sp) return 'Sort inconnu'
      if (a.action === 'ajouter') {
        if (!c.spells.some((s) => s.id === sp.id)) c.spells.push(sp)
        return `Sort ajouté : ${sp.name}`
      }
      c.spells = c.spells.filter((s) => s.id !== sp.id)
      return `Sort retiré : ${sp.name}`
    }
    case 'quete': {
      const a = T.quete.parse(input)
      if (a.action === 'ajouter') {
        const r = applyChanges(st, [{ op: 'quete_ajout', target: a.world_id, amount: 6, text: a.nom, raison: a.objectif, item: null }], ctx)
        return r.applied.length ? 'Quête ajoutée.' : r.rejected.join(' ; ')
      }
      const q = st.quests.find((x) => x.id === a.id || normalize(x.name) === normalize(a.nom ?? ''))
      if (!q) return 'Quête introuvable'
      if (a.action === 'modifier') {
        if (a.nom) q.name = a.nom
        if (a.objectif) q.objective = a.objectif
        return 'Quête modifiée.'
      }
      const status = { terminer: 'terminee', echouer: 'echouee', relancer: 'active', abandonner: 'abandonnee' }[a.action]!
      q.status = status as typeof q.status
      const clk = st.clocks.find((k) => k.id === q.clockId)
      if (clk) clk.done = status !== 'active'
      return `Quête : ${status}`
    }
    case 'pnj': {
      const a = T.pnj.parse(input)
      if (a.action === 'ajouter_figurant') {
        const id = a.id.startsWith('figurant:') ? a.id : `figurant:${normalize(a.nom ?? a.id).replace(/\s+/g, '-')}`
        const n = ensureNpc(st, ctx, id, a.nom)
        if (n && a.notes) n.notes = a.notes
        return n ? `Ajouté : ${n.name}` : 'Impossible'
      }
      const n = st.npcs[a.id] ?? ensureNpc(st, ctx, a.id, a.nom)
      if (!n) return `PNJ introuvable : ${a.id}`
      switch (a.action) {
        case 'modifier':
          if (a.nom) n.name = a.nom
          if (a.notes) n.notes = a.notes
          return 'PNJ modifié.'
        case 'fusionner': {
          const o = a.cible_id ? st.npcs[a.cible_id] : undefined
          if (!o) return 'Cible introuvable'
          n.knows = Array.from(new Set([...n.knows, ...o.knows]))
          n.notes = [n.notes, o.notes].filter(Boolean).join(' ')
          delete st.npcs[o.id]
          for (const m of st.memories) m.entities = m.entities.map((e) => (e === o.id ? n.id : e))
          return `${o.name} fusionné dans ${n.name}.`
        }
        case 'attitude': {
          const att = ATTITUDES.find((x) => normalize(x) === normalize(a.attitude ?? ''))
          if (!att) return 'Attitude inconnue'
          n.attitude = att as Attitude
          return `Attitude : ${att}`
        }
        case 'groupe_ajouter':
          n.inParty = true
          return `${n.name} rejoint le groupe.`
        case 'groupe_retirer':
          n.inParty = false
          return `${n.name} quitte le groupe.`
        case 'statut':
          if (a.statut) n.status = a.statut
          return `Statut : ${n.status}`
        case 'supprimer':
          delete st.npcs[n.id]
          return 'Fiche supprimée.'
      }
      return 'Action inconnue'
    }
    case 'reecrire_tour': {
      const a = T.reecrire_tour.parse(input)
      const t = deps.camp.turns.find((x) => x.n === a.tour)
      if (!t) return 'Tour introuvable'
      t.narration = a.texte
      return `Tour ${a.tour} réécrit.`
    }
  }
  return 'Outil inconnu'
}

function gmContext(deps: GameDeps): string {
  const st = deps.camp.state
  return [
    `CAMPAGNE « ${deps.camp.title} » — monde ${deps.world.name}, tour ${deps.camp.turnCount}.`,
    characterSheet(st.character, deps.world.id, deps.world),
    `RÉSUMÉ : ${st.summary || '(pas encore de résumé)'}`,
    `DERNIERS TOURS :\n${deps.camp.turns.slice(-6).map((t) => `Tour ${t.n} : ${t.action} → ${t.resultLabel}. ${t.narration.slice(0, 300)}`).join('\n')}`,
    `SOUVENIRS :\n${st.memories.map((m) => `[${m.id}] (tour ${m.turn}) ${m.text}${m.conflict ? ' ⚠ ' + m.conflict : ''}`).join('\n') || '(aucun)'}`,
    `QUÊTES :\n${st.quests.map((q) => `[${q.id}] ${q.name} (${q.status}) : ${q.objective}`).join('\n') || '(aucune)'}`,
    `PNJ ET MONSTRES :\n${Object.values(st.npcs).map((n) => `[${n.id}] ${n.name} — ${n.status}, ${n.attitude}${n.inParty ? ', groupe' : ''}`).join('\n') || '(aucun)'}`,
  ].join('\n\n')
}

/** Envoie un message au MJ hors fiction ; renvoie sa réponse (les outils sont exécutés au passage). */
export async function gmChat(deps: GameDeps, userText: string): Promise<string> {
  const camp = deps.camp
  const history: BetaMessageParam[] = camp.gmChat.slice(-12).map((m) => ({ role: m.role, content: m.text }))
  if (history.length && history[0].role === 'assistant') history.shift()
  const messages: BetaMessageParam[] = [...history, { role: 'user', content: `${gmContext(deps)}\n\n---\nMESSAGE DU JOUEUR : ${userText}` }]
  const done: string[] = []
  let reply = ''
  for (let i = 0; i < 6; i++) {
    const { message, text, usage } = await callText(deps.cfg, { model: deps.cfg.narratorModel, system: [{ type: 'text', text: GM_CHAT_SYSTEM }], messages, tools: TOOLS, maxTokens: 4000, effort: 'low', signal: deps.signal })
    camp.cost.usd += usage.usd
    reply = text
    const uses = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use')
    if (!uses.length || message.stop_reason !== 'tool_use') break
    messages.push({ role: 'assistant', content: message.content as Anthropic.Beta.BetaContentBlockParam[] })
    messages.push({
      role: 'user',
      content: uses.map((u) => {
        let out: string
        let isError = false
        try {
          out = exec(deps, u.name, u.input)
        } catch (e) {
          out = `Entrée invalide : ${e instanceof Error ? e.message : String(e)}`
          isError = true
        }
        done.push(out)
        return { type: 'tool_result' as const, tool_use_id: u.id, content: out, is_error: isError }
      }),
    })
  }
  camp.gmChat.push({ role: 'user', text: userText }, { role: 'assistant', text: reply || done.join('\n') })
  return reply
}
