/** Aides IA hors partie : « Surprends-moi » et « Compléter avec l'IA » dans l'éditeur de monde. */
import type { AiConfig } from '../ai/client'
import { cachedText, callJSON } from '../ai/client'
import { CHARGEN_SYSTEM, WORLD_COMPLETE_SYSTEM } from '../ai/prompts'
import { CharacterGenSchema, WorldEntriesSchema } from '../engine/schemas'
import { CLASSES, standardArray } from '../engine/content'
import type { CharacterDraft } from '../engine/content'
import type { WorldBible, WorldEntry } from '../engine/types'
import { entryToText, worldIndex, worldSummary } from '../engine/world'

export async function surpriseCharacter(cfg: AiConfig, world: WorldBible | undefined, wish: string): Promise<{ draft: CharacterDraft; usd: number }> {
  const { data, usage } = await callJSON(cfg, CharacterGenSchema, {
    model: cfg.cheapModel,
    system: [{ type: 'text', text: CHARGEN_SYSTEM }],
    messages: [{ role: 'user', content: `${world ? worldSummary(world).slice(0, 4000) : 'Monde de fantasy sombre.'}\n\nClasses possibles : ${CLASSES.map((c) => `${c.name} (${c.description})`).join(' ; ')}\n${wish ? `Souhait du joueur : ${wish}` : ''}` }],
    maxTokens: 1500,
  })
  const cls = CLASSES.find((c) => c.name === data.className) ?? CLASSES[0]
  return { draft: { name: data.name, appearance: data.appearance, className: cls.name, background: data.background, abilities: standardArray(cls) }, usd: usage.usd }
}

/** Champs du modèle par type (repris de MODELE_MONDE.md) pour guider la complétion. */
export const TEMPLATE_FIELDS: Record<string, string[]> = {
  plan: ['nature', 'description et ambiance', 'lois particulières', 'comment on y accède', 'qui y vit', 'dangers', 'lien avec le monde principal', 'SECRET'],
  dieu: ['titre et domaines', 'apparence et symboles', 'personnalité et caractère', 'alliés / rivaux / famille', 'culte', 'dons et malédictions accordés', 'manifestations connues', 'SECRET'],
  culte: ['divinités vénérées', 'dogmes et morale', 'organisation', 'puissance et territoires', 'relations avec les autres cultes'],
  legende: ['récit connu du peuple', 'part de vérité', 'lieux et objets liés', 'SECRET'],
  peuple: ['apparence, durée de vie, aptitudes', 'origine', 'culture', 'langue(s) et expressions typiques', 'territoire', 'relations avec les autres peuples', 'noms typiques', 'rôle dans le monde'],
  pays: ['type', 'dirigeant et régime', 'capitale', 'peuples majoritaires', 'culte dominant', 'économie et ressources', 'armée et menaces', 'relations', 'climat et paysages', 'ambiance et clichés locaux', 'villes principales', 'régions internes', 'SECRET'],
  ville: ['pays / région', 'taille et population', 'gouvernement et lois', 'économie', 'ambiance', 'quartiers et lieux marquants', 'factions présentes', 'PNJ importants', 'dangers et criminalité', 'accroches d’aventures', 'distances et durées vers les lieux voisins', 'SECRET'],
  lieu: ['type', 'emplacement et accès', 'description et ambiance', 'habitants et gardiens', 'dangers et pièges', 'trésors et objets', 'histoire', 'niveau de danger', 'lieux liés', 'SECRET'],
  faction: ['type', 'but officiel / but réel', 'méthodes', 'chef et cadres', 'membres typiques', 'ressources et territoire', 'alliés / ennemis', 'opinion générale sur les aventuriers', 'signes distinctifs', 'horloge de menace'],
  pnj: ['rôle et titre', 'espèce / peuple, âge, apparence', 'voix et manière de parler', 'posture et gestes', 'personnalité', 'but actuel', 'ce qu’il sait', 'SECRET ce qu’il cache', 'relations', 'lieu habituel', 'équipement', 'statistiques', 'attitude de départ envers le joueur', 'manière de réagir'],
  monstre: ['type et taille', 'apparence et comportement', 'habitat et régions', 'niveau de danger', 'statistiques', 'tactique de combat', 'butin', 'légendes locales'],
  objet: ['type', 'rareté et valeur', 'effets et bonus', 'contreparties', 'origine et histoire', 'où le trouver', 'SECRET'],
  secret: ['la vérité', 'qui la connaît', 'indices à découvrir', 'condition de révélation', 'conséquences'],
  quete: ['commanditaire et lieu de départ', 'objectif', 'obstacles et antagonistes', 'horloge', 'récompenses', 'fins possibles', 'liens avec factions, secrets et lieux'],
  menace: ['but', 'horloge', 'événements déclencheurs', 'signes visibles pour le joueur'],
  age: ['dates', 'résumé', 'conséquences encore visibles aujourd’hui'],
  evenement: ['date', 'ce qui s’est passé', 'SECRET version réelle', 'personnes et lieux impliqués'],
  langue: ['origine, écriture, qui la parle'],
}

/** Propose de nouveaux éléments d'une catégorie, cohérents avec l'existant (à valider par le joueur). */
export async function completeWorld(cfg: AiConfig, world: WorldBible, type: string, count: number, wish: string): Promise<{ entries: WorldEntry[]; usd: number }> {
  const existing = Object.values(world.entries).filter((e) => e.type === type)
  const { data, usage } = await callJSON(cfg, WorldEntriesSchema, {
    model: cfg.narratorModel,
    system: [{ type: 'text', text: WORLD_COMPLETE_SYSTEM }, cachedText(`${worldSummary(world)}\n\nINDEX :\n${worldIndex(world)}`, cfg.cacheTtl)],
    messages: [
      {
        role: 'user',
        content: `CATÉGORIE : ${type}\nMODÈLE DE CHAMPS : ${(TEMPLATE_FIELDS[type] ?? []).join(' | ')}\n\nFICHES EXISTANTES DE CETTE CATÉGORIE :\n${existing.slice(0, 12).map((e) => entryToText(e, e.fields, 800)).join('\n\n') || '(aucune)'}\n\nPropose ${count} nouvel(s) élément(s). Identifiants au format « ${type}:slug-sans-accents ».${wish ? `\nSouhait : ${wish}` : ''}`,
      },
    ],
    maxTokens: 12000,
    effort: 'medium',
  })
  const entries: WorldEntry[] = data.entrees
    .filter((e) => /^[a-z]+:[a-z0-9][a-z0-9_-]*$/.test(e.id) && !world.entries[e.id])
    .map((e) => ({ id: e.id.startsWith(type + ':') ? e.id : `${type}:${e.id.split(':')[1]}`, type, name: e.nom, fields: Object.fromEntries(e.champs.map((c) => [c.cle, c.valeur])) }))
  return { entries, usd: usage.usd }
}
