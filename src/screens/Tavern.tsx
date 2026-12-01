/** Accueil : la taverne. Campagnes en cours, nouvelle aventure, aventure rapide. */
import { useEffect, useState } from 'react'
import { useStore } from '../store'
import type { Campaign, WorldBible } from '../engine/types'
import { deleteCampaign, listCampaigns, listCharacters, listWorlds, saveCampaign, saveCharacter } from '../db'
import { buildCharacter, randomDraft } from '../engine/content'
import { newCampaign } from '../engine/campaign'

function playedLabel(t: number): string {
  const days = Math.floor((Date.now() - t) / 86400000)
  if (days <= 0) return 'JOUÉ AUJOURD’HUI'
  if (days === 1) return 'JOUÉ HIER'
  return `JOUÉ IL Y A ${days} JOURS`
}

export function Tavern() {
  const { go, openCampaign, apiKey, notify, rev } = useStore()
  const [camps, setCamps] = useState<Campaign[] | null>(null)
  const [worlds, setWorlds] = useState<WorldBible[]>([])
  const [busy, setBusy] = useState(false)

  const refresh = async () => {
    setCamps(await listCampaigns())
    setWorlds(await listWorlds())
  }
  useEffect(() => {
    void refresh()
  }, [rev]) // rev change aussi quand la synchro apporte des parties d'un autre appareil

  /** Aventure rapide : personnage tiré localement, monde prédéfini, ouverture générée à l'arrivée. */
  const quick = async () => {
    if (!apiKey) {
      notify('Saisis d’abord ta clé API dans les Réglages.')
      go('reglages')
      return
    }
    setBusy(true)
    const ws = worlds.length ? worlds : await listWorlds()
    const world = ws.find((w) => w.id === 'monde-sombrecloche') ?? ws[0]
    if (!world) {
      notify('Aucun monde disponible.')
      setBusy(false)
      return
    }
    const ch = buildCharacter(randomDraft())
    await saveCharacter(ch)
    const c = newCampaign(JSON.parse(JSON.stringify(ch)), world)
    c.quick = true
    await saveCampaign(c)
    await openCampaign(c)
  }

  const worldName = (id: string) => worlds.find((w) => w.id === id)?.name ?? 'monde inconnu'

  return (
    <div className="page">
      <div className="hero">
        <div>
          <span className="candle" />
          <span className="candle" />
          <span className="candle" />
        </div>
        <h1>La Taverne</h1>
        <p className="muted">Asseyez-vous près du feu. Le narrateur vous attend.</p>
      </div>

      {!apiKey && (
        <div className="card" style={{ borderColor: 'var(--warn)', marginBottom: 16 }}>
          <b>Première visite ?</b> Saisis ta clé API Anthropic dans les Réglages : elle reste uniquement sur cet appareil.
          <div style={{ marginTop: 8 }}>
            <button className="btn primary" onClick={() => go('reglages')}>
              Ouvrir les réglages
            </button>
          </div>
        </div>
      )}

      <div className="grid2" style={{ marginBottom: 20 }}>
        <button className="btn primary" onClick={() => go('nouvelle')}>
          Nouvelle aventure
        </button>
        <button className="btn" disabled={busy} onClick={() => void quick()}>
          {busy ? 'Préparation…' : '⚡ Aventure rapide'}
        </button>
      </div>

      <h2>Vos campagnes</h2>
      {camps === null && <p className="muted">Chargement…</p>}
      {camps?.length === 0 && <p className="muted">Aucune campagne pour l’instant. Le premier verre est offert.</p>}
      <div className="col" style={{ gap: 12 }}>
        {camps?.map((c) => (
          <div key={c.id} className="card camp-card">
            <div className="row">
              <div className="avatar">{c.state.character.portrait}</div>
              <div style={{ flex: 1 }}>
                <h3 style={{ margin: 0 }}>{c.title}</h3>
                <div className="meta">
                  TOUR {c.turnCount} · {playedLabel(c.lastPlayedAt)} · {worldName(c.worldId).toUpperCase()}
                </div>
              </div>
            </div>
            <div className="small muted">
              {c.state.character.className} niv. {c.state.character.level} · {c.state.locationName} · coût estimé {c.cost.usd.toFixed(2)} ${c.state.combat ? ' · ⚔ combat en cours' : ''}
            </div>
            <div className="row">
              <button className="btn primary" onClick={() => void openCampaign(c)}>
                Poursuivre votre histoire
              </button>
              <button
                className="btn small ghost"
                onClick={async () => {
                  const t = prompt('Nouveau nom de la campagne :', c.title)
                  if (t?.trim()) {
                    c.title = t.trim()
                    await saveCampaign(c)
                    void refresh()
                  }
                }}
              >
                Renommer
              </button>
              <button
                className="btn small danger"
                onClick={async () => {
                  if (confirm(`Supprimer « ${c.title} » ? Cette action est définitive (pense à sauvegarder).`)) {
                    await deleteCampaign(c.id)
                    void refresh()
                  }
                }}
              >
                Supprimer
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="grid2" style={{ marginTop: 24 }}>
        <button className="btn" onClick={() => go('mondes')}>
          Mondes
        </button>
        <button className="btn" onClick={() => go('personnage')}>
          Personnages
        </button>
        <button className="btn" onClick={() => go('reglages')}>
          Réglages
        </button>
      </div>
      <PartyOfHeroes />
    </div>
  )
}

function PartyOfHeroes() {
  const [n, setN] = useState(0)
  useEffect(() => {
    void listCharacters().then((l) => setN(l.length))
  }, [])
  return n ? <p className="small muted center">{n} personnage(s) enregistré(s).</p> : null
}
