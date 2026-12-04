/**
 * Réglages de l'app. La clé API est stockée à part, uniquement sur cet appareil
 * (localStorage), et n'est jamais affichée en clair ni exportée.
 */
import type { AiConfig, Effort } from '../ai/client'
import { DEFAULT_MODELS } from '../ai/client'
import type { StyleSettings } from '../ai/prompts'

export interface Settings {
  narratorModel: string
  arbiterModel: string
  cheapModel: string
  strongArbiter: boolean
  effort: Effort
  narratorThinking: boolean
  fallbacks: boolean
  cacheTtl: '5m' | '1h'
  language: string
  length: StyleSettings['length']
  maturity: number
  person: StyleSettings['person']
  suggestions: boolean
  continuityCheck: boolean
  autoRoll: boolean // « dés aléatoires » : lancer sans glisser
  dice3d: boolean
  diceSkin: string
  boardSkin: string
  sounds: boolean
  vibration: boolean
  musicVolume: number
  musicAuto: boolean
  theme: 'sombre' | 'clair'
  fontScale: number // en %
  additionMode: 'strict' | 'souple'
  quickCombatAuto: boolean // escarmouches mineures résolues sans plateau
  enemyAI: 'ia' | 'script'
  developer: boolean
  notifications: boolean
  syncUrl: string
  syncToken: string
  thresholdsBlocking: boolean
  /** Version des réglages enregistrés (migrations de valeurs par défaut). */
  settingsVersion?: number
}

export const DEFAULT_SETTINGS: Settings = {
  narratorModel: DEFAULT_MODELS.narrator,
  arbiterModel: DEFAULT_MODELS.arbiter,
  cheapModel: DEFAULT_MODELS.cheap,
  strongArbiter: false,
  effort: 'low',
  narratorThinking: false,
  fallbacks: true,
  cacheTtl: '1h',
  language: 'français',
  length: 'moyenne',
  maturity: 2,
  person: 'troisieme',
  suggestions: true,
  continuityCheck: true,
  autoRoll: false,
  dice3d: true,
  diceSkin: 'obsidienne',
  boardSkin: 'auto',
  sounds: true,
  vibration: true,
  musicVolume: 40,
  musicAuto: false,
  theme: 'sombre',
  fontScale: 100,
  additionMode: 'strict',
  quickCombatAuto: true,
  enemyAI: 'ia',
  developer: false,
  notifications: false,
  syncUrl: '',
  syncToken: '',
  thresholdsBlocking: false,
}

const SETTINGS_KEY = 'taverne.settings'
const SETTINGS_VERSION = 4
const KEY_KEY = 'taverne.apiKey'

function safeGet(k: string): string | null {
  try {
    return globalThis.localStorage?.getItem(k) ?? null
  } catch {
    return null
  }
}
function safeSet(k: string, v: string | null): void {
  try {
    if (v === null) globalThis.localStorage?.removeItem(k)
    else globalThis.localStorage?.setItem(k, v)
  } catch {
    /* stockage indisponible (navigation privée) */
  }
}

export function loadSettings(): Settings {
  try {
    const raw = safeGet(SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS, settingsVersion: SETTINGS_VERSION }
    const s = { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) }
    // v2 : l'arbitre renforcé (Sonnet pour les actions longues) coûtait cher pour peu de gain.
    if ((s.settingsVersion ?? 1) < 2) s.strongArbiter = false
    // v3 : le décor du plateau suit le lieu du combat ; l'ancien décor par défaut passe en automatique.
    if ((s.settingsVersion ?? 1) < 3 && s.boardSkin === 'taverne') s.boardSkin = 'auto'
    // v4 : entre deux tours, on dépasse souvent 5 minutes (lecture, jet de dé) : le cache expirait
    // et tout le contexte était réécrit au prix fort. Le cache d'une heure coûte moins cher au total.
    if ((s.settingsVersion ?? 1) < 4) {
      s.cacheTtl = '1h'
      s.narratorThinking = false
    }
    s.settingsVersion = SETTINGS_VERSION
    return s
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(s: Settings): void {
  safeSet(SETTINGS_KEY, JSON.stringify(s))
}

export function loadApiKey(): string {
  return safeGet(KEY_KEY) ?? ''
}

export function saveApiKey(k: string): void {
  safeSet(KEY_KEY, k.trim() || null)
}

export function maskKey(k: string): string {
  return k ? `${k.slice(0, 7)}…${k.slice(-4)}` : ''
}

export function aiConfig(s: Settings, apiKey: string): AiConfig {
  return {
    apiKey,
    narratorModel: s.narratorModel,
    arbiterModel: s.arbiterModel,
    cheapModel: s.cheapModel,
    strongArbiter: s.strongArbiter,
    effort: s.effort,
    narratorThinking: s.narratorThinking,
    fallbacks: s.fallbacks,
    cacheTtl: s.cacheTtl,
  }
}

export function styleOf(s: Settings): StyleSettings {
  return { language: s.language, length: s.length, maturity: s.maturity, person: s.person }
}
