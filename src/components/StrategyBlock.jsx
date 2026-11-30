import { useState } from 'react'
import FormattedText from './FormattedText'
import { normalizeStrategy, hasStrategy, thresholdLabel, STRATEGY_TEXT_FIELDS } from '../utils/helpers'

// ─── Collapsible section ─────────────────────────────────────────────────────
// Controlled when `open` + `onToggle` are passed; otherwise manages its own state.
export function CollapsibleSection({ title, badges, actions, open, onToggle, defaultOpen = false, highlight = false, children }) {
  const [localOpen, setLocalOpen] = useState(defaultOpen)
  const isOpen = open ?? localOpen
  const toggle = onToggle ?? (() => setLocalOpen(o => !o))

  return (
    <div className={`collapsible${highlight ? ' collapsible-highlight' : ''}`}>
      <div className="collapsible-header" onClick={toggle}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
          style={{ flexShrink: 0, color: 'var(--text3)', transform: isOpen ? 'none' : 'rotate(-90deg)', transition: 'transform 0.15s' }}>
          <polyline points="6 9 12 15 18 9" />
        </svg>
        <span className="collapsible-title">{title}</span>
        {badges}
        {actions && (
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 4 }} onClick={e => e.stopPropagation()}>
            {actions}
          </div>
        )}
      </div>
      {isOpen && <div className="collapsible-body">{children}</div>}
    </div>
  )
}

// ─── Threshold chips (shown in combat when crossed) ──────────────────────────
export function TriggerChips({ triggers }) {
  if (!triggers) return null
  return (
    <>
      {triggers.retreat && <span className="trigger-chip trigger-retreat">Retreat</span>}
      {triggers.wounded && <span className="trigger-chip trigger-wounded">Wounded</span>}
    </>
  )
}

function Row({ label, children, active }) {
  return (
    <div className={`strategy-row${active ? ' strategy-row-active' : ''}`}>
      <div className="strategy-row-label">{label}</div>
      <div className="strategy-row-value">{children}</div>
    </div>
  )
}

// ─── Strategy display ────────────────────────────────────────────────────────
// Shows the library strategy, then (optionally) this creature's own note, which
// adds to the library strategy rather than replacing it.
export default function StrategyView({ strategy, instanceNote, instanceLabel = 'This creature', triggers, fontSize = 12, emptyText, stacked = false }) {
  const s = normalizeStrategy(strategy)
  const hasLib = hasStrategy(strategy)
  const hasInstance = !!(instanceNote && instanceNote.trim())

  if (!hasLib && !hasInstance) {
    return emptyText ? <div style={{ fontSize, color: 'var(--text3)' }}>{emptyText}</div> : null
  }

  const retreatShown = s.retreatAt !== null || s.retreatNote.trim()
  const woundedShown = s.woundedAt !== null || s.woundedNote.trim()

  return (
    <div className={`strategy-view${stacked ? ' strategy-stacked' : ''}`} style={{ fontSize }}>
      {hasLib && (
        <>
          {retreatShown && (
            <Row label="Retreats At" active={triggers?.retreat}>
              {[thresholdLabel(s.retreatAt), s.retreatNote.trim()].filter(Boolean).join(' · ')}
            </Row>
          )}
          {woundedShown && (
            <Row label="When Wounded" active={triggers?.wounded}>
              {[thresholdLabel(s.woundedAt), s.woundedNote.trim()].filter(Boolean).join(' · ')}
            </Row>
          )}
          {STRATEGY_TEXT_FIELDS.filter(f => s[f.key].trim()).map(f => (
            <Row key={f.key} label={f.label}>{s[f.key]}</Row>
          ))}
          {s.notes.trim() && (
            <div style={{ marginTop: 6 }}>
              <FormattedText text={s.notes} fontSize={fontSize} />
            </div>
          )}
        </>
      )}
      {hasInstance && (
        <div className="strategy-instance">
          <div className="strategy-instance-label">{instanceLabel}</div>
          <FormattedText text={instanceNote} fontSize={fontSize} color="var(--text)" />
        </div>
      )}
    </div>
  )
}
