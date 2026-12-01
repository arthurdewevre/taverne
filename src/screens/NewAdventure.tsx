/** Nouvelle aventure : choix du monde, puis du personnage (existant ou nouveau). Et l'écran Personnages. */
import { useEffect, useState } from 'react'
import { useStore } from '../store'
import type { Character, WorldBible } from '../engine/types'
import { deleteCharacter, listCampaigns, listCharacters, listWorlds, saveCampaign, saveCharacter } from '../db'
import { newCampaign } from '../engine/campaign'
import { CharacterCreator } from './CharacterCreator'
import { uid } from '../engine/dice'

export const pendingWorld: { id: string | null } = { id: null }

export function NewAdventure() {
  const { go, openCampaign } = useStore()
  const [worlds, setWorlds] = useState<WorldBible[]>([])
  const [chars, setChars] = useState<Character[]>([])
  const [world, setWorld] = useState<WorldBible | null>(null)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    void (async () => {
      const ws = await listWorlds()
      setWorlds(ws)
      if (pendingWorld.id) {
        setWorld(ws.find((w) => w.id === pendingWorld.id) ?? null)
        pendingWorld.id = null
      }
      setChars(await listCharacters())
    })()
  }, [])

  const start = async (ch: Character) => {
    if (!world) return
    // La réputation persiste d'une campagne à l'autre dans le même monde (même personnage).
    const previous = (await listCampaigns()).filter((c) => c.worldId === world.id && c.state.character.id === ch.id).sort((a, b) => b.lastPlayedAt - a.lastPlayedAt)[0]
    const hero: Character = JSON.parse(JSON.stringify(ch))
    if (previous) hero.reputation[world.id] = { ...(previous.state.character.reputation[world.id] ?? {}) }
    const c = newCampaign(hero, world)
    await saveCampaign(c)
    await openCampaign(c)
  }

  return (
    <div className="page">
      <button className="btn ghost small" onClick={() => go('taverne')}>
        ← Taverne
      </button>
      <h1>Nouvelle aventure</h1>
      {!world ? (
        <>
          <h2>1. Choisis un monde</h2>
          <div className="col">
            {worlds.map((w) => (
              <button key={w.id} className="card" style={{ textAlign: 'left', cursor: 'pointer' }} onClick={() => setWorld(w)}>
                <h3 style={{ margin: 0 }}>{w.name}</h3>
                <div className="small muted">
                  {w.theme} · version {w.version}
                </div>
                <p style={{ margin: '6px 0 0' }}>{w.hook}</p>
              </button>
            ))}
          </div>
          <button className="btn" style={{ marginTop: 12 }} onClick={() => go('mondes')}>
            Gérer les mondes…
          </button>
        </>
      ) : (
        <>
          <div className="row">
            <h2 style={{ flex: 1, margin: 0 }}>Monde : {world.name}</h2>
            <button className="btn small ghost" onClick={() => setWorld(null)}>
              Changer
            </button>
          </div>
          <h2 style={{ marginTop: 16 }}>2. Choisis ton personnage</h2>
          {creating ? (
            <CharacterCreator
              world={world}
              onCancel={() => setCreating(false)}
              onDone={async (ch) => {
                await saveCharacter(ch)
                await start(ch)
              }}
            />
          ) : (
            <div className="col">
              <button className="btn primary" onClick={() => setCreating(true)}>
                Créer un nouveau personnage
              </button>
              {chars.map((c) => (
                <div key={c.id} className="card row">
                  <div className="avatar">{c.portrait}</div>
                  <div style={{ flex: 1 }}>
                    <b>{c.name}</b>
                    <div className="small muted">
                      {c.className} niv. {c.level} · {c.background}
                    </div>
                  </div>
                  <button className="btn" onClick={() => void start(c)}>
                    Commencer votre histoire
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

export function Characters() {
  const { go } = useStore()
  const [chars, setChars] = useState<Character[]>([])
  const [creating, setCreating] = useState(false)
  const refresh = async () => setChars(await listCharacters())
  useEffect(() => {
    void refresh()
  }, [])
  return (
    <div className="page">
      <button className="btn ghost small" onClick={() => go('taverne')}>
        ← Taverne
      </button>
      <h1>Personnages</h1>
      <p className="small muted">Un personnage enregistré peut partir dans plusieurs campagnes. Chaque campagne en garde sa propre copie ; la réputation se transmet d’une campagne à l’autre dans un même monde.</p>
      {creating ? (
        <CharacterCreator
          onCancel={() => setCreating(false)}
          onDone={async (c) => {
            await saveCharacter(c)
            setCreating(false)
            void refresh()
          }}
        />
      ) : (
        <button className="btn primary" onClick={() => setCreating(true)}>
          Créer un personnage
        </button>
      )}
      <div className="col" style={{ marginTop: 12 }}>
        {chars.map((c) => (
          <div key={c.id} className="card row">
            <div className="avatar">{c.portrait}</div>
            <div style={{ flex: 1 }}>
              <b>{c.name}</b>
              <div className="small muted">
                {c.className} · {c.background}
              </div>
              <div className="small muted">{c.appearance}</div>
            </div>
            <button
              className="btn small"
              onClick={async () => {
                await saveCharacter({ ...JSON.parse(JSON.stringify(c)), id: uid('pj-'), name: `${c.name} (copie)`, createdAt: Date.now() })
                void refresh()
              }}
            >
              Dupliquer
            </button>
            <button
              className="btn small danger"
              onClick={async () => {
                if (confirm(`Supprimer ${c.name} ? Les campagnes existantes ne sont pas touchées.`)) {
                  await deleteCharacter(c.id)
                  void refresh()
                }
              }}
            >
              Supprimer
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
