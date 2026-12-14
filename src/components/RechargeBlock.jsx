import { useState } from 'react'
import {
  normalizeRechargeAbility, rechargeLabel, rechargeDefenseLine, rechargeDamageParts,
  formatDamagePart, SPELL_ACTION_TYPES,
} from '../utils/helpers'

// Read-only list of recharge abilities for the library, encounter preview and
// combat panel. In combat, pass `spent` ({ [abilityId]: true }) and
// `onSetReady(abilityId, ready)` to show a Ready / Spent toggle on each line.

function RechargeLine({ ability, isLast, spent, onSetReady }) {
  const [open, setOpen] = useState(false)
  const a = normalizeRechargeAbility(ability)
  const parts = rechargeDamageParts(a)
  const defense = rechargeDefenseLine(a)
  const hasDesc = !!a.description?.trim()
  const actionType = SPELL_ACTION_TYPES.find(t => t.id === a.actionType)
  const showStatus = !!onSetReady

  return (
    <div style={{ borderBottom: isLast ? 'none' : '1px solid var(--border)', borderLeft: '3px solid var(--yellow)' }}>
      <div
        onClick={() => hasDesc && setOpen(o => !o)}
        style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '7px 12px', cursor: hasDesc ? 'pointer' : 'default' }}
      >
        <div style={{ flex: 1, minWidth: 0, opacity: showStatus && spent ? 0.6 : 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{a.name || 'Unnamed Ability'}</span>
            <span className="tag tag-yellow" style={{ fontSize: 9 }}>{rechargeLabel(a)}</span>
            {a.actionType !== 'action' && (
              <span className="tag tag-blue" style={{ fontSize: 9 }}>{actionType?.label}</span>
            )}
          </div>
          {(a.area || defense) && (
            <div style={{ fontSize: 11, color: 'var(--text3)', fontFamily: 'DM Mono, monospace', marginTop: 1 }}>
              {[a.area, defense].filter(Boolean).join(' · ')}
            </div>
          )}
          {parts.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
              {parts.map((p, i) => (
                <span key={i} style={{
                  fontSize: 11, fontFamily: 'DM Mono, monospace',
                  color: 'var(--accent-text)', background: 'var(--accent-bg)',
                  padding: '1px 7px', borderRadius: 99,
                }}>
                  {i > 0 ? '+ ' : ''}{formatDamagePart(p)}
                </span>
              ))}
            </div>
          )}
        </div>

        {showStatus && (
          <button
            type="button"
            onClick={e => { e.stopPropagation(); onSetReady(a.id, !!spent) }}
            title={spent ? 'Spent — click to mark it recharged' : 'Ready — click to mark it used'}
            className={`recharge-chip ${spent ? 'spent' : 'ready'}`}
            style={{ border: 'none', cursor: 'pointer', flexShrink: 0, marginTop: 2, textDecoration: 'none' }}
          >
            {spent ? 'Spent' : 'Ready'}
          </button>
        )}

        {hasDesc && (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
            style={{ color: 'var(--text3)', flexShrink: 0, marginTop: 4, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }}>
            <polyline points="6 9 12 15 18 9" />
          </svg>
        )}
      </div>
      {open && hasDesc && (
        <div style={{ padding: '6px 12px 8px', fontSize: 11, color: 'var(--text2)', lineHeight: 1.5, background: 'var(--surface2)', borderTop: '1px solid var(--border)' }}>
          {a.description}
        </div>
      )}
    </div>
  )
}

export default function RechargeBlock({ abilities = [], spent = null, onSetReady = null }) {
  if (!abilities.length) return null
  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', overflow: 'hidden' }}>
      {abilities.map((a, i) => (
        <RechargeLine
          key={a.id || i}
          ability={a}
          isLast={i === abilities.length - 1}
          spent={!!spent?.[a.id]}
          onSetReady={onSetReady}
        />
      ))}
    </div>
  )
}
