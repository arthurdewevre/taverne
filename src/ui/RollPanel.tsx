/** Panneau de jet : compétence, modificateur, difficulté, chances, d20 à lancer en glissant. */
import { useState } from 'react'
import type { RollResult } from '../engine/types'
import type { PendingRoll } from '../game/turn'
import { DIFFICULTY_LABEL, resultLabel } from '../engine/rules'
import { D20 } from './Dice'
import { sfxDice, sfxResult, vibrate } from './fx'
import { useStore } from '../store'

interface Props {
  pending: PendingRoll
  action: string
  roll: () => RollResult
  onResolved: (r: RollResult) => void
  onCancel: () => void
}

export function RollPanel({ pending, action, roll, onResolved, onCancel }: Props) {
  const settings = useStore((s) => s.settings)
  const [result, setResult] = useState<RollResult | null>(null)
  const [shown, setShown] = useState(false)
  const sign = pending.modifier >= 0 ? '+' : ''

  return (
    <div className="modal-wrap">
      <div className="modal">
        <div className="dice-stage">
          <div className="caps muted">{action.length > 80 ? action.slice(0, 80) + '…' : action}</div>
          <h2 style={{ margin: 0 }}>{pending.skill ?? pending.ability}</h2>
          <div className="muted">
            {sign}
            {pending.modifier} · DD {pending.dc} ({DIFFICULTY_LABEL[pending.difficulty]}){pending.advantage ? ` · ${pending.advantage === 'avantage' ? 'avantage' : 'désavantage'}` : ''}
          </div>
          <div className="small muted">Chances de réussite : {Math.round(pending.chance * 100)} %</div>
          {settings.dice3d ? (
            <D20
              skin={settings.diceSkin}
              auto={settings.autoRoll}
              disabled={!!result}
              onThrow={() => {
                const r = roll()
                setResult(r)
                sfxDice()
                vibrate([20, 40, 20, 40, 30])
                return r.natural
              }}
              onDone={() => {
                setShown(true)
                vibrate(60)
              }}
            />
          ) : (
            <button
              className="btn primary"
              disabled={!!result}
              onClick={() => {
                const r = roll()
                setResult(r)
                setShown(true)
                sfxDice()
                vibrate(60)
              }}
            >
              Lancer le d20
            </button>
          )}
          {!result && settings.dice3d && !settings.autoRoll && <div className="muted caps">Glissez pour lancer</div>}
          {result && shown && (
            <ResultView
              r={result}
              onContinue={() => {
                sfxResult(result.success)
                onResolved(result)
              }}
            />
          )}
          {!result && (
            <button className="btn ghost small" onClick={onCancel}>
              Renoncer à l'action
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function ResultView({ r, onContinue }: { r: RollResult; onContinue: () => void }) {
  const label = resultLabel(r)
  return (
    <div className="col center" style={{ alignItems: 'center' }}>
      <div className={`dice-result ${r.critical === 'nat1' ? 'nat1' : ''}`}>{label}</div>
      <div className="muted">
        d20 {r.rolls.length > 1 ? `(${r.rolls.join(' et ')}) ` : ''}= {r.natural} {r.modifier >= 0 ? '+' : '−'} {Math.abs(r.modifier)} = <b>{r.total}</b> contre {r.dc}
      </div>
      <button className="btn primary" onClick={onContinue} autoFocus>
        Continuer
      </button>
    </div>
  )
}
