import { useState } from 'react'
import BulletTextarea from './BulletTextarea'
import { normalizeStrategy, STRATEGY_TEXT_FIELDS, THRESHOLD_PRESETS } from '../utils/helpers'

// HP threshold picker: None / 70% / 40% / Custom %
function ThresholdPicker({ value, onChange }) {
  const isPreset = THRESHOLD_PRESETS.some(p => p.value === value)
  const [custom, setCustom] = useState(value !== null && value !== undefined && !isPreset)
  const mode = value === null || value === undefined ? (custom ? 'custom' : 'none')
    : isPreset && !custom ? String(value) : 'custom'

  function handleMode(m) {
    if (m === 'none')   { setCustom(false); onChange(null) }
    else if (m === 'custom') { setCustom(true); onChange(value ?? 50) }
    else { setCustom(false); onChange(Number(m)) }
  }

  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      <select value={mode} onChange={e => handleMode(e.target.value)} style={{ flex: 1 }}>
        <option value="none">No HP trigger</option>
        {THRESHOLD_PRESETS.map(p => <option key={p.value} value={String(p.value)}>{p.label}</option>)}
        <option value="custom">Custom %</option>
      </select>
      {mode === 'custom' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          <span style={{ fontSize: 12, color: 'var(--text3)' }}>≤</span>
          <input
            type="number" min={1} max={100}
            value={value ?? ''}
            onChange={e => {
              const n = parseInt(e.target.value)
              onChange(isNaN(n) ? null : Math.max(1, Math.min(100, n)))
            }}
            style={{ width: 64, textAlign: 'center' }}
          />
          <span style={{ fontSize: 12, color: 'var(--text3)' }}>% HP</span>
        </div>
      )}
    </div>
  )
}

// Strategy tab of the monster form.
export default function StrategyEditor({ strategy, onChange }) {
  const s = normalizeStrategy(strategy)
  const set = (key, val) => onChange({ ...s, [key]: val })

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ fontSize: 12, color: 'var(--text3)', lineHeight: 1.5 }}>
        DM reminders for how this monster fights. Everything is optional; empty fields are hidden.
        Encounters can add per-creature notes on top of this.
      </div>

      {/* Retreat + Wounded thresholds */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div className="strategy-edit-card">
          <div className="field-label">Retreats At</div>
          <ThresholdPicker value={s.retreatAt} onChange={v => set('retreatAt', v)} />
          <input
            type="text" style={{ marginTop: 6 }}
            value={s.retreatNote}
            placeholder="Other conditions, e.g. when outnumbered, if the leader falls"
            onChange={e => set('retreatNote', e.target.value)}
          />
        </div>
        <div className="strategy-edit-card">
          <div className="field-label">When Wounded</div>
          <ThresholdPicker value={s.woundedAt} onChange={v => set('woundedAt', v)} />
          <input
            type="text" style={{ marginTop: 6 }}
            value={s.woundedNote}
            placeholder="How it changes, e.g. goes berserk, switches to ranged"
            onChange={e => set('woundedNote', e.target.value)}
          />
        </div>
      </div>

      {STRATEGY_TEXT_FIELDS.map(f => (
        <div key={f.key}>
          <div className="field-label">{f.label}</div>
          <input
            type="text"
            value={s[f.key]}
            placeholder={f.placeholder}
            onChange={e => set(f.key, e.target.value)}
          />
        </div>
      ))}

      <div>
        <div className="field-label" style={{ marginBottom: 6 }}>Strategy Notes</div>
        <BulletTextarea
          rows={6}
          value={s.notes}
          placeholder={'• Opens with…\n• If cornered…'}
          onChange={v => set('notes', v)}
        />
      </div>
    </div>
  )
}
