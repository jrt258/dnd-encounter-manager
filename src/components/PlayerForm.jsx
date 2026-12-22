import { useState } from 'react'
import { playerDetails } from '../utils/combatTracking'

export default function PlayerForm({ initial, onSave, onClose }) {
  const [data, setData] = useState(() => playerDetails(initial ?? {}))
  const set = (field, val) => setData(d => ({ ...d, [field]: val }))

  function handleSave() {
    if (!data.name.trim()) { alert('Character needs a name!'); return }
    const validNumber = value => value === '' || (Number.isSafeInteger(Number(value)) && Number(value) >= 0)
    if (!validNumber(data.ac) || !validNumber(data.passivePerception)) {
      alert('AC and passive perception must be whole, nonnegative numbers, or blank.')
      return
    }
    // Only save DM-facing details. Callers merge these into existing records
    // so older character sheet data is not destroyed.
    onSave({
      ...data, name: data.name.trim(), playerName: data.playerName.trim(),
      ac: data.ac === '' ? '' : Number(data.ac),
      passivePerception: data.passivePerception === '' ? '' : Number(data.passivePerception),
    })
  }

  return (
    <div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <div style={{ flex: 2 }}>
            <label className="field-label" htmlFor="player-character-name">Character Name *</label>
            <input type="text" id="player-character-name" value={data.name} onChange={e => set('name', e.target.value)} />
          </div>
          <div style={{ flex: 1 }}>
            <label className="field-label" htmlFor="player-name">Player Name</label>
            <input type="text" id="player-name" value={data.playerName} placeholder="Optional" onChange={e => set('playerName', e.target.value)} />
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div style={{ flex: 1 }}>
            <label className="field-label" htmlFor="player-ac">Armor Class</label>
            <input id="player-ac" type="number" min={0} value={data.ac} placeholder="—" onChange={e => set('ac', e.target.value)} />
          </div>
          <div style={{ flex: 1 }}>
            <label className="field-label" htmlFor="player-perception">Passive Perception</label>
            <input id="player-perception" type="number" min={0} value={data.passivePerception} placeholder="—" onChange={e => set('passivePerception', e.target.value)} />
          </div>
        </div>
        <div>
          <label className="field-label" htmlFor="player-notes">DM Notes</label>
          <textarea id="player-notes" rows={5} value={data.notes} placeholder="Character motivations, reminders, story details…" onChange={e => set('notes', e.target.value)} />
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
        {onClose && <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>}
        <button type="button" className="btn btn-accent" onClick={handleSave}>Save Character</button>
      </div>
    </div>
  )
}
