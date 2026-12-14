import { useState } from 'react'
import NumberInput from './NumberInput'
import {
  uid, EMPTY_RECHARGE_ABILITY, RECHARGE_OPTIONS, SPELL_ACTION_TYPES, DAMAGE_TYPES,
  ABILITY_KEYS, ABILITY_LABELS, normalizeRechargeAbility, rechargeLabel,
  rechargeDefenseLine, rechargeDamageText, diceAverage,
} from '../utils/helpers'

// Editor for recharge abilities (breath weapons and the like). Each ability can
// be used once, then the monster rolls a d6 at the start of its turn to get it
// back. Colour key: yellow = recharge.

function Segmented({ value, options, onChange }) {
  return (
    <div style={{ display: 'flex', border: '1px solid var(--border-strong)', borderRadius: 'var(--radius-sm)', overflow: 'hidden' }}>
      {options.map((opt, i) => (
        <button
          key={opt.id}
          type="button"
          onClick={() => onChange(opt.id)}
          style={{
            flex: 1,
            padding: '7px 10px',
            border: 'none',
            borderRight: i < options.length - 1 ? '1px solid var(--border-strong)' : 'none',
            background: value === opt.id ? 'var(--accent)' : 'var(--surface2)',
            color: value === opt.id ? '#fff' : 'var(--text2)',
            fontFamily: 'DM Sans, sans-serif',
            fontSize: 12,
            fontWeight: 600,
            cursor: 'pointer',
            transition: 'background 0.12s, color 0.12s',
            whiteSpace: 'nowrap',
          }}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}

function TrashIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /><path d="M9 6V4h6v2" />
    </svg>
  )
}

// ─── One recharge ability ─────────────────────────────────────────────────────

function RechargeRow({ ability: a, expanded, onToggle, onUpdate, onRemove }) {
  const update = changes => onUpdate(a.id, changes)
  const defense = rechargeDefenseLine(a)
  const damage = rechargeDamageText(a)
  const actionType = SPELL_ACTION_TYPES.find(t => t.id === a.actionType)
  const autoAvg = diceAverage(a.damage)

  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', marginBottom: 6, overflow: 'hidden', background: 'var(--surface)' }}>
      {/* Collapsed header */}
      <div
        style={{
          display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', cursor: 'pointer',
          background: expanded ? 'var(--surface2)' : 'var(--surface)',
          borderBottom: expanded ? '1px solid var(--border)' : 'none',
          borderLeft: '3px solid var(--yellow)',
        }}
        onClick={onToggle}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {a.name || 'Unnamed Ability'}
            <span className="tag tag-yellow" style={{ fontSize: 9 }}>{rechargeLabel(a)}</span>
            {a.actionType !== 'action' && (
              <span className="tag tag-blue" style={{ fontSize: 9 }}>{actionType?.label}</span>
            )}
          </div>
          {(defense || damage || a.area) && (
            <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 1, fontFamily: 'DM Mono, monospace', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {[a.area, defense, damage].filter(Boolean).join(' · ')}
            </div>
          )}
        </div>

        <button
          type="button"
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text3)', padding: 4, display: 'flex', borderRadius: 'var(--radius-xs)', transition: 'color 0.1s' }}
          onClick={e => { e.stopPropagation(); onRemove(a.id) }}
          onMouseEnter={e => e.currentTarget.style.color = 'var(--accent)'}
          onMouseLeave={e => e.currentTarget.style.color = 'var(--text3)'}
          title="Remove ability"
        >
          <TrashIcon />
        </button>

        <svg
          width="13" height="13" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
          style={{ color: 'var(--text3)', flexShrink: 0, transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </div>

      {/* Expanded form */}
      {expanded && (
        <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>

          {/* Name + Recharge */}
          <div style={{ display: 'flex', gap: 8 }}>
            <div style={{ flex: 2 }}>
              <div className="field-label">Ability Name</div>
              <input
                type="text"
                value={a.name}
                placeholder="e.g. Fire Breath"
                onChange={e => update({ name: e.target.value })}
              />
            </div>
            <div style={{ flex: 1 }}>
              <div className="field-label">Recharge</div>
              <select
                value={a.rechargeOn}
                onChange={e => update({ rechargeOn: parseInt(e.target.value) })}
                title="The d6 roll needed at the start of the monster's turn to use it again"
              >
                {RECHARGE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
          </div>

          {/* Action type */}
          <div>
            <div className="field-label" style={{ marginBottom: 6 }}>Used As</div>
            <Segmented
              value={a.actionType}
              options={SPELL_ACTION_TYPES.map(t => ({ id: t.id, label: t.label }))}
              onChange={val => update({ actionType: val })}
            />
          </div>

          {/* Area */}
          <div>
            <div className="field-label">Area / Range</div>
            <input
              type="text"
              value={a.area}
              placeholder="e.g. 60-foot cone, 30-foot line, or range 30/60 ft."
              onChange={e => update({ area: e.target.value })}
            />
          </div>

          {/* Defense */}
          <div>
            <div className="field-label" style={{ marginBottom: 6 }}>Defense / Save</div>
            <Segmented
              value={a.defenseType}
              options={[{ id: 'save', label: 'Save' }, { id: 'attack', label: 'Attack Roll' }, { id: 'none', label: 'None' }]}
              onChange={val => update({ defenseType: val })}
            />
          </div>

          {a.defenseType === 'save' && (
            <div style={{ display: 'flex', gap: 8 }}>
              <div style={{ flex: 1 }}>
                <div className="field-label">Save Ability</div>
                <select value={a.saveAbility} onChange={e => update({ saveAbility: e.target.value })}>
                  {ABILITY_KEYS.map(ab => <option key={ab} value={ab}>{ABILITY_LABELS[ab]}</option>)}
                </select>
              </div>
              <div style={{ flex: 1 }}>
                <div className="field-label">Save DC</div>
                <NumberInput
                  min={1} max={30}
                  value={a.saveDC}
                  onChange={val => update({ saveDC: val })}
                />
              </div>
              <div style={{ flex: 2 }}>
                <div className="field-label">On Successful Save</div>
                <input
                  type="text"
                  value={a.onSave}
                  placeholder="e.g. half damage"
                  onChange={e => update({ onSave: e.target.value })}
                />
              </div>
            </div>
          )}

          {a.defenseType === 'attack' && (
            <div style={{ display: 'flex', gap: 8 }}>
              <div style={{ width: 120 }}>
                <div className="field-label">Hit Bonus</div>
                <NumberInput
                  value={a.hitBonus}
                  onChange={val => update({ hitBonus: val })}
                />
              </div>
            </div>
          )}

          {/* Damage */}
          <div style={{ display: 'flex', gap: 8 }}>
            <div style={{ flex: 3 }}>
              <div className="field-label">Damage Dice</div>
              <input
                type="text"
                value={a.damage}
                placeholder="e.g. 16d6 — leave blank for no damage"
                onChange={e => update({ damage: e.target.value })}
              />
            </div>
            <div style={{ flex: 2 }}>
              <div className="field-label">Average</div>
              <NumberInput
                min={0}
                allowEmpty
                value={a.damageAverage ?? null}
                placeholder={autoAvg !== null ? `${autoAvg} (auto)` : '—'}
                title="Leave blank to use the dice average"
                onChange={val => update({ damageAverage: val })}
              />
            </div>
            <div style={{ flex: 3 }}>
              <div className="field-label">Damage Type</div>
              <select value={a.damageType} onChange={e => update({ damageType: e.target.value })}>
                {DAMAGE_TYPES.map(t => (
                  <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Description */}
          <div>
            <div className="field-label">Description / Other Effects</div>
            <textarea
              rows={3}
              value={a.description}
              placeholder="e.g. On a failed save the target is also Restrained until the end of its next turn."
              onChange={e => update({ description: e.target.value })}
            />
          </div>

          {/* Preview */}
          <div style={{ fontSize: 12, color: 'var(--text2)', lineHeight: 1.5 }}>
            <span style={{ fontWeight: 700, fontStyle: 'italic', color: 'var(--text)' }}>
              {a.name || 'Unnamed Ability'} ({rechargeLabel(a)}).{' '}
            </span>
            {[a.area, rechargeDefenseLine(a), damage && `${damage} damage`].filter(Boolean).join(' · ') || '—'}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Editor ───────────────────────────────────────────────────────────────────

export default function RechargeEditor({ abilities = [], onChange }) {
  const [expandedId, setExpandedId] = useState(null)
  const list = abilities.map(normalizeRechargeAbility)

  function add() {
    const a = { ...EMPTY_RECHARGE_ABILITY, id: uid() }
    onChange([...list, a])
    setExpandedId(a.id)
  }

  function update(id, changes) {
    onChange(list.map(a => a.id === id ? { ...a, ...changes } : a))
  }

  function remove(id) {
    onChange(list.filter(a => a.id !== id))
    if (expandedId === id) setExpandedId(null)
  }

  return (
    <div>
      <div style={{
        fontSize: 12, color: 'var(--text2)', lineHeight: 1.5, marginBottom: 12,
        padding: '9px 12px', borderRadius: 'var(--radius-sm)',
        background: 'var(--yellow-bg)', border: '1px solid var(--yellow)',
      }}>
        Abilities like a breath weapon. After the monster uses one, it is spent until the monster
        rolls a d6 at the start of its turn and gets the recharge number or higher. In combat the
        runner tracks which are ready and reminds you to roll.
      </div>

      {list.length === 0 && (
        <p style={{ fontSize: 13, color: 'var(--text3)', marginBottom: 10 }}>No recharge abilities added yet.</p>
      )}

      {list.map(a => (
        <RechargeRow
          key={a.id}
          ability={a}
          expanded={expandedId === a.id}
          onToggle={() => setExpandedId(expandedId === a.id ? null : a.id)}
          onUpdate={update}
          onRemove={remove}
        />
      ))}

      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={add}
        style={{ marginTop: 4 }}
      >
        + Add Recharge Ability
      </button>
    </div>
  )
}
