/** Création de personnage : classe, historique, caractéristiques (points ou tirage), aide IA. */
import { useMemo, useState } from 'react'
import type { Abilities, Character, WorldBible } from '../engine/types'
import { ABILITIES } from '../engine/types'
import { BACKGROUNDS, buildCharacter, CLASSES, POINT_BUDGET, POINT_COST, pointsSpent, randomDraft, rollAbilities, standardArray, initials } from '../engine/content'
import type { CharacterDraft } from '../engine/content'
import { abilityMod, armorClass, equippedWeapons } from '../engine/rules'
import { surpriseCharacter } from '../game/assist'
import { aiConfig } from '../game/settings'
import { useStore } from '../store'

const AB_LABEL: Record<string, string> = { FOR: 'Force', DEX: 'Dextérité', CON: 'Constitution', INT: 'Intelligence', SAG: 'Sagesse', CHA: 'Charisme' }

export function CharacterCreator({ world, onDone, onCancel }: { world?: WorldBible; onDone: (c: Character) => void; onCancel?: () => void }) {
  const { settings, apiKey, notify } = useStore()
  const [d, setD] = useState<CharacterDraft>(() => {
    const cls = CLASSES[0]
    return { name: '', appearance: '', className: cls.name, background: BACKGROUNDS[0], abilities: standardArray(cls) }
  })
  const [mode, setMode] = useState<'points' | 'tirage'>('points')
  const [wish, setWish] = useState('')
  const [busy, setBusy] = useState(false)
  const preview = useMemo(() => buildCharacter({ ...d, name: d.name || 'Aperçu' }), [d])
  const spent = pointsSpent(d.abilities)
  const cls = CLASSES.find((c) => c.name === d.className)!

  const setAb = (k: keyof Abilities, v: number) => setD({ ...d, abilities: { ...d.abilities, [k]: v } })
  const pointsOk = mode === 'tirage' || spent <= POINT_BUDGET

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="grid2">
        <label className="field">
          Nom
          <input type="text" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
        </label>
        <label className="field">
          Portrait (initiales ou emoji)
          <input type="text" maxLength={3} value={d.portrait ?? ''} placeholder={initials(d.name || '?')} onChange={(e) => setD({ ...d, portrait: e.target.value })} />
        </label>
      </div>
      <div className="row">
        <button className="btn" onClick={() => setD(randomDraft())}>
          🎲 Au hasard
        </button>
        <input type="text" placeholder="Une envie ? (ex. une voleuse au grand cœur)" value={wish} onChange={(e) => setWish(e.target.value)} style={{ flex: 1, minWidth: 180 }} />
        <button
          className="btn"
          disabled={busy || !apiKey}
          title={apiKey ? '' : 'Nécessite une clé API'}
          onClick={async () => {
            setBusy(true)
            try {
              const r = await surpriseCharacter(aiConfig(settings, apiKey), world, wish)
              setD(r.draft)
            } catch (e) {
              notify(e instanceof Error ? e.message : String(e))
            } finally {
              setBusy(false)
            }
          }}
        >
          {busy ? '…' : '✨ Surprends-moi'}
        </button>
      </div>
      <label className="field">
        Apparence
        <textarea rows={2} value={d.appearance} onChange={(e) => setD({ ...d, appearance: e.target.value })} placeholder="Ce que les autres voient en premier." />
      </label>
      <div className="grid2">
        <label className="field">
          Classe
          <select
            value={d.className}
            onChange={(e) => {
              const c = CLASSES.find((x) => x.name === e.target.value)!
              setD({ ...d, className: c.name, abilities: mode === 'points' ? standardArray(c) : d.abilities })
            }}
          >
            {CLASSES.map((c) => (
              <option key={c.name}>{c.name}</option>
            ))}
          </select>
          <span className="small">{cls.description}</span>
        </label>
        <label className="field">
          Historique
          <input type="text" list="backgrounds" value={d.background} onChange={(e) => setD({ ...d, background: e.target.value })} />
          <datalist id="backgrounds">
            {BACKGROUNDS.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </label>
      </div>

      <div className="card">
        <div className="row">
          <h3 style={{ margin: 0, flex: 1 }}>Caractéristiques</h3>
          <button className={`btn small ${mode === 'points' ? 'primary' : ''}`} onClick={() => setMode('points')}>
            Répartition ({POINT_BUDGET} pts)
          </button>
          <button
            className={`btn small ${mode === 'tirage' ? 'primary' : ''}`}
            onClick={() => {
              setMode('tirage')
              setD({ ...d, abilities: rollAbilities() })
            }}
          >
            Tirage 4d6
          </button>
        </div>
        {mode === 'points' && (
          <div className={`small ${spent > POINT_BUDGET ? 'error' : 'muted'}`}>
            Points dépensés : {spent} / {POINT_BUDGET}
          </div>
        )}
        <div className="grid2" style={{ marginTop: 8 }}>
          {ABILITIES.map((k) => (
            <div key={k} className="row">
              <span style={{ width: 110 }}>{AB_LABEL[k]}</span>
              {mode === 'points' ? (
                <>
                  <button className="btn small" disabled={d.abilities[k] <= 8} onClick={() => setAb(k, d.abilities[k] - 1)} aria-label={`Baisser ${AB_LABEL[k]}`}>
                    −
                  </button>
                  <b style={{ width: 28, textAlign: 'center' }}>{d.abilities[k]}</b>
                  <button className="btn small" disabled={d.abilities[k] >= 15 || spent + (POINT_COST[d.abilities[k] + 1] - POINT_COST[d.abilities[k]]) > POINT_BUDGET} onClick={() => setAb(k, d.abilities[k] + 1)} aria-label={`Monter ${AB_LABEL[k]}`}>
                    +
                  </button>
                </>
              ) : (
                <b style={{ width: 28, textAlign: 'center' }}>{d.abilities[k]}</b>
              )}
              <span className="muted small">
                ({abilityMod(d.abilities[k]) >= 0 ? '+' : ''}
                {abilityMod(d.abilities[k])})
              </span>
            </div>
          ))}
        </div>
        {mode === 'tirage' && (
          <button className="btn small" style={{ marginTop: 8 }} onClick={() => setD({ ...d, abilities: rollAbilities() })}>
            Relancer
          </button>
        )}
      </div>

      <div className="card small">
        <b>Aperçu :</b> PV {preview.maxHp} · CA {armorClass(preview)} · {preview.maxMp ? `PM ${preview.maxMp} · ` : ''}armes : {equippedWeapons(preview).map((w) => `${w.name} (${w.damage})`).join(', ')}
        <div className="muted">Équipement : {preview.inventory.map((i) => i.name).join(', ')}</div>
        {preview.spells.length > 0 && <div className="muted">Sorts : {preview.spells.map((s) => s.name).join(', ')}</div>}
      </div>

      <div className="row">
        {onCancel && (
          <button className="btn ghost" onClick={onCancel}>
            Annuler
          </button>
        )}
        <button className="btn primary" disabled={!d.name.trim() || !pointsOk} onClick={() => onDone(buildCharacter(d))}>
          Valider le personnage
        </button>
      </div>
    </div>
  )
}
