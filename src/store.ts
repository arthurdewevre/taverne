/**
 * État de l'interface (zustand). L'état de jeu lui-même vit dans l'objet
 * Campaign (moteur) ; le store se contente de le tenir et de signaler les
 * changements (compteur `rev`) après chaque mutation.
 */
import { create } from 'zustand'
import type { Campaign, WorldBible } from './engine/types'
import type { Settings } from './game/settings'
import { loadApiKey, loadSettings, saveApiKey, saveSettings, aiConfig } from './game/settings'
import type { GameDeps } from './game/turn'
import { getWorld, saveCampaign } from './db'
import type { SyncStatus } from './sync'

export type Screen = 'taverne' | 'nouvelle' | 'personnage' | 'mondes' | 'editeur' | 'partie' | 'reglages'

interface UiState {
  screen: Screen
  editorWorldId: string | null
  settings: Settings
  apiKey: string
  camp: Campaign | null
  world: WorldBible | null
  rev: number
  toast: string | null
  sync: SyncStatus
  go: (s: Screen) => void
  openEditor: (worldId: string) => void
  setSettings: (patch: Partial<Settings>) => void
  setApiKey: (k: string) => void
  openCampaign: (c: Campaign) => Promise<void>
  closeCampaign: () => void
  touch: () => void
  persist: () => Promise<void>
  notify: (t: string) => void
  deps: (extra?: Partial<GameDeps>) => GameDeps
}

export const useStore = create<UiState>((set, get) => ({
  screen: 'taverne',
  editorWorldId: null,
  settings: loadSettings(),
  apiKey: loadApiKey(),
  camp: null,
  world: null,
  rev: 0,
  toast: null,
  sync: { at: null, error: null, running: false },
  go: (screen) => set({ screen }),
  openEditor: (worldId) => set({ editorWorldId: worldId, screen: 'editeur' }),
  setSettings: (patch) => {
    const settings = { ...get().settings, ...patch }
    saveSettings(settings)
    set({ settings })
  },
  setApiKey: (k) => {
    saveApiKey(k)
    set({ apiKey: k.trim() })
  },
  openCampaign: async (c) => {
    const world = (await getWorld(c.worldId, c.worldVersion)) ?? null
    if (!world) {
      get().notify('Le monde de cette campagne est introuvable sur cet appareil. Importe-le d’abord.')
      return
    }
    set({ camp: c, world, screen: 'partie', rev: get().rev + 1 })
  },
  closeCampaign: () => set({ camp: null, world: null, screen: 'taverne' }),
  touch: () => set({ rev: get().rev + 1 }),
  persist: async () => {
    const c = get().camp
    if (c) await saveCampaign(c)
    set({ rev: get().rev + 1 })
  },
  notify: (t) => {
    set({ toast: t })
    setTimeout(() => {
      if (get().toast === t) set({ toast: null })
    }, 4000)
  },
  deps: (extra = {}) => {
    const s = get()
    if (!s.camp || !s.world) throw new Error('Aucune campagne ouverte')
    return { cfg: aiConfig(s.settings, s.apiKey), settings: s.settings, world: s.world, camp: s.camp, ...extra }
  },
}))
