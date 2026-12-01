/** Racine de l'app : thème, mondes intégrés, navigation entre écrans. */
import { useEffect, useState } from 'react'
import { useStore } from './store'
import { builtinWorlds } from './worlds'
import { getWorld, saveWorld } from './db'
import { Tavern } from './screens/Tavern'
import { NewAdventure, Characters } from './screens/NewAdventure'
import { Worlds } from './screens/Worlds'
import { WorldEditor } from './screens/WorldEditor'
import { Game } from './screens/Game'
import { Settings } from './screens/Settings'
import { startAutoSync, syncNow } from './sync'

/** Enregistre les mondes fournis avec l'app s'ils manquent (une version par BUILTIN_VERSION). */
async function seedWorlds(): Promise<void> {
  for (const w of builtinWorlds()) {
    if ((await getWorld(w.id, w.version))?.version !== w.version) await saveWorld(w)
  }
}

export default function App() {
  const { screen, settings, toast } = useStore()
  const [ready, setReady] = useState(false)

  useEffect(() => {
    void seedWorlds()
      .catch((e) => console.error('Mondes intégrés :', e))
      .finally(() => {
        setReady(true)
        startAutoSync()
        void syncNow()
      })
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme
    document.documentElement.style.setProperty('--fs', String(settings.fontScale / 100))
  }, [settings.theme, settings.fontScale])

  if (!ready) return <div className="page center muted">Allumage des bougies…</div>

  return (
    <div className="app">
      {screen === 'taverne' && <Tavern />}
      {screen === 'nouvelle' && <NewAdventure />}
      {screen === 'personnage' && <Characters />}
      {screen === 'mondes' && <Worlds />}
      {screen === 'editeur' && <WorldEditor />}
      {screen === 'partie' && <Game />}
      {screen === 'reglages' && <Settings />}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
