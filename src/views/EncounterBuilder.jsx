import { useState, useMemo, useRef, useLayoutEffect } from 'react';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { MAX_ADD_BATCH, entryCount, encounterCounts, batchQuantity, addMonsterBatch, partyAddedCount, partyPickerOpen, rememberRecentMonster, filterLibraryScope } from '../utils/encounterBuilder';
import { playerDetails, updatePlayerSnapshots } from '../utils/combatTracking';
import Modal from '../components/Modal';
import MonsterForm from '../components/MonsterForm';
import PlayerForm from '../components/PlayerForm';
import SpellcastingBlock from '../components/SpellcastingBlock';
import AttacksBlock from '../components/AttacksBlock';
import RechargeBlock from '../components/RechargeBlock';
import MonsterTraitsBlock from '../components/MonsterTraitsBlock';
import AbilityGrid from '../components/AbilityGrid';
import FormattedText from '../components/FormattedText';
import BulletTextarea from '../components/BulletTextarea';
import StrategyView, { CollapsibleSection } from '../components/StrategyBlock';
import { normalizeMonster, hasDefenses, otherSpeeds, hasStrategy } from '../utils/helpers';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function uid() {
  return Math.random().toString(36).slice(2, 9) + Date.now().toString(36);
}

function makeEncounter(name = 'New Encounter') {
  return { id: uid(), name, entries: [] };
}

const CR_XP = {
  '0': 10, '0.125': 25, '0.25': 50, '0.5': 100,
  '1': 200, '2': 450, '3': 700, '4': 1100, '5': 1800,
  '6': 2300, '7': 2900, '8': 3900, '9': 5000, '10': 5900,
};

// Allies fight for the party, so they don't contribute to the encounter's XP.
function encounterXp(entries) {
  return entries
    .filter(e => e.type === 'monster' && !e.monster?.isAlly)
    .reduce((sum, e) => sum + ((CR_XP[String(e.monster?.cr ?? 0)] ?? 0) * (e.count || 1)), 0);
}

function crNumber(cr) {
  if (cr === undefined || cr === '' || cr === null) return -1;
  const fracs = { '0.125': 0.125, '0.25': 0.25, '0.5': 0.5 };
  if (fracs[String(cr)] !== undefined) return fracs[String(cr)];
  const n = parseFloat(cr);
  return isNaN(n) ? -1 : n;
}

function crLabel(cr) {
  if (cr === undefined || cr === '' || cr === null) return '—';
  const fracs = { '0.125': '⅛', '0.25': '¼', '0.5': '½' };
  return fracs[String(cr)] ?? String(cr);
}

function matchesCrFilter(cr, filter) {
  if (filter === 'all') return true;
  const n = crNumber(cr);
  if (filter === '5plus') return n >= 5;
  return Math.abs(n - parseFloat(filter)) < 0.001;
}


const CR_BRACKETS = [
  { label: 'All CR', value: 'all' },
  { label: 'CR 0',   value: '0' },
  { label: 'CR ⅛',   value: '0.125' },
  { label: 'CR ¼',   value: '0.25' },
  { label: 'CR ½',   value: '0.5' },
  { label: 'CR 1',   value: '1' },
  { label: 'CR 2',   value: '2' },
  { label: 'CR 3',   value: '3' },
  { label: 'CR 4',   value: '4' },
  { label: 'CR 5+',  value: '5plus' },
];

// ─── Icons ────────────────────────────────────────────────────────────────────

const IconDuplicate = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="9" y="9" width="13" height="13" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);
const IconDelete = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="3 6 5 6 21 6" />
    <path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /><path d="M9 6V4h6v2" />
  </svg>
);
const IconEdit = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
  </svg>
);
const IconStrategy = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4" />
    <path d="M14 3h7v7" /><path d="M21 3l-9 9" />
  </svg>
);
const IconX = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

// ─── Compact library controls ──────────────────────────────────────────────────

function SectionToggle({ open, onToggle, controls, children }) {
  return <button type="button" className="builder-section-toggle" aria-expanded={open}
    aria-controls={controls} onClick={onToggle}>
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
      style={{ transform: open ? 'rotate(90deg)' : 'none' }}>
      <polyline points="9 6 15 12 9 18" />
    </svg>
    {children}
  </button>;
}

function LibraryMonsterRow({ monster: m, alreadyAdded, onPreview, onEdit, onAdd }) {
  const [draft, setDraft] = useState('1');
  const count = batchQuantity(draft);
  function add() {
    if (!count) return;
    onAdd(m, count);
    setDraft('1');
  }
  return (
    <div className="list-row builder-monster-row">
      <button type="button" className="builder-monster-preview" onClick={() => onPreview(m)} title={m.name}>
        <span className="combatant-dot dot-monster" style={m.isAlly ? { background: 'var(--green)' } : {}} />
        <span className="list-row-main">
          <span className="list-row-title">{m.name}</span>
          <span className="list-row-sub">
            {m.isAlly ? 'Ally · ' : ''}{m.type || 'Monster'}
            {m.cr !== undefined && m.cr !== '' ? ' · CR ' + crLabel(m.cr) : ''}
            {' · ' + (m.hp ?? '—') + ' HP · ' + (m.ac ?? '—') + ' AC'}
          </span>
          {alreadyAdded > 0 && <span className="builder-added-count">{alreadyAdded} in encounter</span>}
        </span>
      </button>
      <div className="builder-monster-controls">
        <button type="button" className="btn-icon" title={'Edit ' + m.name} aria-label={'Edit ' + m.name} onClick={() => onEdit(m)}><IconEdit /></button>
        <div className="stepper builder-quantity">
          <button type="button" className="stepper-btn" aria-label={'Decrease quantity for ' + m.name}
            disabled={count <= 1} onClick={() => setDraft(String(Math.max(1, count - 1)))}>−</button>
          <input type="number" inputMode="numeric" min={1} max={MAX_ADD_BATCH} step={1}
            aria-label={'Quantity for ' + m.name} value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
            onBlur={() => { if (draft === '') setDraft('1'); }} />
          <button type="button" className="stepper-btn" aria-label={'Increase quantity for ' + m.name}
            disabled={count >= MAX_ADD_BATCH} onClick={() => setDraft(String(Math.min(MAX_ADD_BATCH, (count || 1) + 1)))}>+</button>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" disabled={!count}
          aria-label={'Add ' + (count || '') + ' ' + m.name} onClick={add}>+ Add{count > 1 ? ' ' + count : ''}</button>
      </div>
    </div>
  );
}

// ─── Monster Card Modal ───────────────────────────────────────────────────────

function MonsterCard({ monster, onClose, onAdd, onEdit }) {
  const [strategyOpen, setStrategyOpen] = useState(false);
  const m = normalizeMonster(monster);

  return (
    <Modal title={m.name} onClose={onClose} wide>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16, alignItems: 'center' }}>
        <span className="tag tag-gray">{m.type || 'Monster'}</span>
        {m.cr !== undefined && m.cr !== '' && <span className="tag tag-amber">CR {crLabel(m.cr)}</span>}
        {m.size && <span className="tag tag-gray">{m.size}</span>}
        {m.isDefault && <span className="tag tag-blue" style={{ fontSize: 9 }}>SRD</span>}
        {m.isAlly && <span className="tag tag-green" style={{ fontSize: 9 }}>Ally</span>}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 20,
        background: 'var(--surface2)', borderRadius: 'var(--radius-sm)', padding: 12 }}>
        {[
          { label: 'Max HP',      value: m.hp ?? '—' },
          { label: 'Armor Class', value: m.ac ?? '—' },
          { label: 'Speed',       value: m.speed ? `${m.speed} ft` : '—',
            sub: otherSpeeds(m).map(t => `${t.id} ${t.value}`).join(' · ') || undefined },
        ].map(s => (
          <div key={s.label} style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text3)', marginBottom: 2 }}>{s.label}</div>
            <div style={{ fontFamily: 'DM Mono, monospace', fontSize: 18, fontWeight: 500, color: 'var(--text)', lineHeight: 1 }}>{s.value}</div>
            {s.sub && <div style={{ fontSize: 10, color: 'var(--text3)', marginTop: 2 }}>{s.sub}</div>}
          </div>
        ))}
      </div>

      {m.abilities && (
        <div style={{ marginBottom: 20 }}>
          <div className="section-heading" style={{ marginTop: 0 }}>Ability Scores</div>
          <AbilityGrid abilities={m.abilities} saves={m.saves} showSaves />
        </div>
      )}

      {hasDefenses(m) && (
        <div style={{ marginBottom: 20 }}>
          <div className="section-heading" style={{ marginTop: 0 }}>Skills &amp; Defenses</div>
          <MonsterTraitsBlock monster={m} />
        </div>
      )}

      {(m.attacks?.length > 0 || m.multiattack) && (
        <div style={{ marginBottom: 20 }}>
          <div className="section-heading" style={{ marginTop: 0 }}>Actions</div>
          <AttacksBlock attacks={m.attacks ?? []} multiattack={m.multiattack} ownerName={m.name} spells={m.spells ?? []} spellcasting={m.spellcasting} />
        </div>
      )}

      {m.rechargeAbilities?.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <div className="section-heading" style={{ marginTop: 0 }}>Recharge Abilities</div>
          <RechargeBlock abilities={m.rechargeAbilities} />
        </div>
      )}

      {m.spells?.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <div className="section-heading" style={{ marginTop: 0 }}>Spellcasting</div>
          <SpellcastingBlock spellcasting={m.spellcasting} spells={m.spells} multiattack={m.multiattack} />
        </div>
      )}

      {m.notes && (
        <div style={{ marginBottom: 20 }}>
          <div className="section-heading" style={{ marginTop: 0 }}>Notes & Traits</div>
          <FormattedText text={m.notes} fontSize={13} />
        </div>
      )}

      <div style={{ marginBottom: 20 }}>
        <CollapsibleSection
          title="Strategy"
          open={strategyOpen}
          onToggle={() => setStrategyOpen(o => !o)}
          badges={!hasStrategy(m.strategy) && <span style={{ fontSize: 11, color: 'var(--text3)' }}>None yet</span>}
          actions={onEdit && (
            <button className="btn btn-ghost btn-sm" style={{ fontSize: 11, padding: '2px 8px' }}
              onClick={() => { onClose(); onEdit(m, 'Strategy'); }}>
              {hasStrategy(m.strategy) ? 'Edit' : '+ Add strategy'}
            </button>
          )}
        >
          <StrategyView strategy={m.strategy} fontSize={13} emptyText="No library strategy for this monster yet." />
        </CollapsibleSection>
      </div>

      <div style={{ paddingTop: 12, borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        {onEdit && (
          <button className="btn btn-ghost" onClick={() => { onClose(); onEdit(m); }}>Edit Monster</button>
        )}
        <button className="btn btn-ghost" onClick={onClose}>Close</button>
        {onAdd && (
          <button className="btn btn-accent" onClick={() => { onAdd(); onClose(); }}>+ Add to Encounter</button>
        )}
      </div>
    </Modal>
  );
}

// ─── Per-instance strategy panel (under a monster entry) ─────────────────────

function instanceName(entry, i) {
  const count = entry.count || 1;
  return count > 1 ? `${entry.name} ${i + 1}` : entry.name;
}

function EntryStrategyPanel({ entry, onChangeInstance, onEditLibrary }) {
  const count = entry.count || 1;
  const notes = entry.instanceStrategies ?? {};
  const libHas = hasStrategy(entry.monster?.strategy);

  return (
    <div style={{ padding: '4px 12px 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <CollapsibleSection
        title="Library strategy"
        badges={!libHas && <span style={{ fontSize: 11, color: 'var(--text3)' }}>None</span>}
        actions={
          <button className="btn btn-ghost btn-sm" style={{ fontSize: 11, padding: '2px 8px' }}
            onClick={onEditLibrary}>
            {libHas ? 'Edit' : '+ Add'}
          </button>
        }
      >
        <StrategyView strategy={entry.monster?.strategy} emptyText="No library strategy yet." stacked />
      </CollapsibleSection>

      <div>
        <div className="section-heading" style={{ marginTop: 0, marginBottom: 4 }}>This encounter</div>
        <div style={{ fontSize: 11, color: 'var(--text3)', marginBottom: 8, lineHeight: 1.4 }}>
          Adds to the library strategy for each creature. Library edits won't overwrite these.
        </div>
        <div className="instance-strategy-list">
          {Array.from({ length: count }, (_, i) => (
            <div key={i}>
              <div className="instance-strategy-name">{instanceName(entry, i)}</div>
              <BulletTextarea
                compact
                rows={2}
                value={notes[i] ?? ''}
                placeholder="e.g. • Hides behind the altar until a PC reaches the shaman"
                onChange={val => onChangeInstance(entry.id, i, val)}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function countInstancePlans(entry) {
  const count = entry.count || 1;
  const notes = entry.instanceStrategies ?? {};
  let n = 0;
  for (let i = 0; i < count; i++) if ((notes[i] ?? '').trim()) n++;
  return n;
}

// ─── Encounter sidebar item ───────────────────────────────────────────────────

function EncounterItem({ enc, active, onSelect, onRename, onDuplicate, onDelete }) {
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft]       = useState(enc.name);

  function commitRename() {
    const trimmed = draft.trim();
    if (trimmed) onRename(enc.id, trimmed);
    else setDraft(enc.name);
    setRenaming(false);
  }

  const { enemies: monsterCount, allies: allyCount, players: playerCount } = encounterCounts(enc.entries);
  const hasContent   = monsterCount > 0 || allyCount > 0 || playerCount > 0;
  const parts = [];
  if (monsterCount > 0) parts.push(`${monsterCount} monster${monsterCount !== 1 ? 's' : ''}`);
  if (allyCount > 0)    parts.push(`${allyCount} ${allyCount !== 1 ? 'allies' : 'ally'}`);
  if (playerCount > 0)  parts.push(`${playerCount} player${playerCount !== 1 ? 's' : ''}`);

  return (
    <div
      data-active-encounter={active ? 'true' : undefined}
      onClick={() => !renaming && onSelect(enc.id)}
      style={{
        padding: '12px 14px', borderRadius: 'var(--radius-sm)',
        background: active ? 'var(--accent-bg)' : 'var(--surface2)',
        border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
        marginBottom: 6, cursor: 'pointer', transition: 'all 0.15s',
      }}
    >
      {renaming ? (
        <input
          autoFocus value={draft}
          onChange={e => setDraft(e.target.value)}
          onBlur={commitRename}
          onKeyDown={e => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') { setDraft(enc.name); setRenaming(false); } }}
          onClick={e => e.stopPropagation()}
          style={{ width: '100%', marginBottom: 8 }}
        />
      ) : (
        <div style={{ fontSize: 13, fontWeight: 600, color: active ? 'var(--accent-text)' : 'var(--text)', marginBottom: hasContent ? 4 : 8 }}>
          {enc.name}
        </div>
      )}
      {hasContent && (
        <div style={{ fontSize: 12, color: active ? 'var(--accent-text)' : 'var(--text2)', marginBottom: 8 }}>
          {parts.join(' · ')}
        </div>
      )}
      <div style={{ display: 'flex', gap: 4 }} onClick={e => e.stopPropagation()}>
        <button className="btn-icon" title="Rename" style={{ padding: 5 }}
          onClick={() => { setDraft(enc.name); setRenaming(true); }}><IconEdit /></button>
        <button className="btn-icon" title="Duplicate" style={{ padding: 5 }}
          onClick={() => onDuplicate(enc.id)}><IconDuplicate /></button>
        <button className="btn-icon danger" title="Delete" style={{ padding: 5 }}
          onClick={() => onDelete(enc.id)}><IconDelete /></button>
      </div>
    </div>
  );
}

// ─── Main EncounterBuilder ────────────────────────────────────────────────────

export default function EncounterBuilder({
  monsters, setMonsters,
  players,  setPlayers,
  encounters, setEncounters,
  activeEncounterId, setActiveEncounterId,
  onRunEncounter, combatActive, combatName,
}) {
  const [search, setSearch]         = useState('');
  const [filterType, setFilterType] = useState('all');
  const [filterCr, setFilterCr]     = useState('all');
  const [filterScope, setFilterScope] = useState('all');
  const [filterRole, setFilterRole] = useState('all');
  const [recentMonsterIds, setRecentMonsterIds] = useLocalStorage('dnd_builder_recent_monsters', []);
  const [partyPreference, setPartyPreference] = useLocalStorage('dnd_builder_party_picker', 'auto');
  const [summaryPartyOpen, setSummaryPartyOpen] = useLocalStorage('dnd_builder_party_summary', false);
  const encounterScrollRef = useRef(null);
  const monsterScrollRef = useRef(null);
  const summaryScrollRef = useRef(null);
  // Reset only the relevant column when its content context changes. The
  // encounter list and other column scroll positions remain independent.
  useLayoutEffect(() => {
    if (monsterScrollRef.current) monsterScrollRef.current.scrollTop = 0;
  }, [activeEncounterId, search, filterType, filterCr, filterScope, filterRole]);
  useLayoutEffect(() => {
    if (summaryScrollRef.current) summaryScrollRef.current.scrollTop = 0;
    const pane = encounterScrollRef.current;
    const selected = pane?.querySelector('[data-active-encounter]');
    if (!pane || !selected) return;
    const paneBox = pane.getBoundingClientRect();
    const itemBox = selected.getBoundingClientRect();
    if (itemBox.bottom > paneBox.bottom) pane.scrollTop += itemBox.bottom - paneBox.bottom + 4;
    else if (itemBox.top < paneBox.top) pane.scrollTop -= paneBox.top - itemBox.top + 4;
  }, [activeEncounterId]);
  const [previewMonster, setPreviewMonster] = useState(null);
  const [monsterEditing, setMonsterEditing] = useState(null);
  const [playerEditing, setPlayerEditing]   = useState(null);
  const [monsterEditTab, setMonsterEditTab] = useState('Stats');
  const [strategyOpenIds, setStrategyOpenIds] = useState({}); // { [entryId]: true }

  function editMonster(m, tab = 'Stats') {
    setMonsterEditTab(tab);
    setMonsterEditing(m);
  }

  function toggleEntryStrategy(id) {
    setStrategyOpenIds(prev => ({ ...prev, [id]: !prev[id] }));
  }

  const allTypes = useMemo(() => {
    const types = [...new Set(monsters.map(m => m.type).filter(Boolean))].sort();
    return ['all', ...types];
  }, [monsters]);

  // ── Monster CRUD — also syncs snapshots in all encounter entries ──────────

  function saveMonster(data) {
    if (monsterEditing === 'new') {
      const saved = { ...data, id: Date.now().toString(), maxHp: data.hp };
      setMonsters(prev => [...prev, saved]);
      setMonsterEditing(null);
      return;
    }
    // Editing an existing monster — user-created OR a default. Defaults are
    // overwritten in place by reusing their id (App's merge then suppresses the
    // built-in default and shows this user copy), so encounter entries that
    // reference the id stay linked.
    const id = monsterEditing.id;
    const saved = { ...monsterEditing, ...data, id, isDefault: false, maxHp: data.hp };
    setMonsters(prev => {
      const exists = prev.some(m => m.id === id);
      return exists ? prev.map(m => m.id === id ? saved : m) : [...prev, saved];
    });
    // Keep encounter entry snapshots in sync so the builder UI stays accurate
    setEncounters(prev => prev.map(enc => ({
      ...enc,
      entries: enc.entries.map(entry =>
        entry.type === 'monster' && entry.sourceId === id
          ? { ...entry, monster: saved, name: saved.name }
          : entry
      ),
    })));
    setMonsterEditing(null);
  }

  // ── Player CRUD — also syncs snapshots in all encounter entries ───────────

  function savePlayer(data) {
    if (playerEditing === 'new') {
      const saved = { ...data, id: Date.now().toString() };
      setPlayers(prev => [...prev, saved]);
    } else {
      const saved = { ...playerEditing, ...data };
      setPlayers(prev => prev.map(p => p.id === playerEditing.id ? saved : p));
      setEncounters(prev => updatePlayerSnapshots(prev, saved));
    }
    setPlayerEditing(null);
  }

  // ── Encounter CRUD ────────────────────────────────────────────────────────

  function createEncounter() {
    const enc = makeEncounter(`Encounter ${encounters.length + 1}`);
    setEncounters(prev => [...prev, enc]);
    setActiveEncounterId(enc.id);
  }

  function renameEncounter(id, name) {
    setEncounters(prev => prev.map(e => e.id === id ? { ...e, name } : e));
  }

  function duplicateEncounter(id) {
    const src = encounters.find(e => e.id === id);
    if (!src) return;
    const copy = { ...src, id: uid(), name: `${src.name} (copy)`, entries: src.entries.map(entry => ({ ...entry, id: uid() })) };
    setEncounters(prev => [...prev, copy]);
    setActiveEncounterId(copy.id);
  }

  function deleteEncounter(id) {
    if (!confirm('Delete this encounter?')) return;
    setEncounters(prev => {
      const next = prev.filter(e => e.id !== id);
      if (activeEncounterId === id) setActiveEncounterId(next.length > 0 ? next[next.length - 1].id : null);
      return next;
    });
  }

  // ── Active encounter entries ──────────────────────────────────────────────

  const activeEncounter = encounters.find(e => e.id === activeEncounterId) ?? null;

  function updateEntries(updater) {
    setEncounters(prev => prev.map(e =>
      e.id === activeEncounterId ? { ...e, entries: updater(e.entries) } : e
    ));
  }

  function addMonster(monster, quantity = 1) {
    if (!activeEncounter || !batchQuantity(quantity)) return;
    updateEntries(entries => addMonsterBatch(entries, monster, quantity, uid()));
    setRecentMonsterIds(prev => rememberRecentMonster(prev, monster.id));
  }

  function addPlayer(player) {
    updateEntries(entries => {
      if (entries.some(e => e.sourceId === player.id && e.type === 'player')) return entries;
      return [...entries, { id: uid(), sourceId: player.id, type: 'player', name: player.name, count: 1, player: { ...playerDetails(player), id: player.id } }];
    });
  }

  function addAllPlayers() {
    updateEntries(entries => [
      ...entries,
      ...players.filter(p => !entries.some(e => e.type === 'player' && e.sourceId === p.id))
        .map(p => ({ id: uid(), sourceId: p.id, type: 'player', name: p.name, count: 1, player: { ...playerDetails(p), id: p.id } })),
    ]);
  }

  function removeEntry(id) {
    updateEntries(entries => entries.filter(e => e.id !== id));
  }

  function changeCount(id, delta) {
    updateEntries(entries =>
      entries
        .map(e => e.id === id ? { ...e, count: Math.max(0, entryCount(e) + delta) } : e)
        .filter(e => e.id !== id || e.count > 0)
    );
  }

  // Per-instance strategy notes live on the entry (not the monster snapshot), keyed by
  // instance index, so syncing from the library never overwrites them.
  function setInstanceStrategy(entryId, index, text) {
    updateEntries(entries => entries.map(e =>
      e.id === entryId
        ? { ...e, instanceStrategies: { ...(e.instanceStrategies ?? {}), [index]: text } }
        : e
    ));
  }

  function clearEntries() {
    if (!activeEncounter?.entries?.length) return;
    if (!confirm('Clear all combatants from this encounter?')) return;
    updateEntries(() => []);
  }

  // Pull the latest library version into this encounter's monster snapshots.
  function syncActiveFromLibrary() {
    if (!activeEncounter) return;
    const monsterEntries = activeEncounter.entries.filter(e => e.type === 'monster');
    const updatable = monsterEntries.filter(e => monsters.some(m => m.id === e.sourceId));
    const missing = monsterEntries.length - updatable.length;
    updateEntries(entries => entries.map(e => {
      if (e.type !== 'monster') return e;
      const lib = monsters.find(m => m.id === e.sourceId);
      return lib ? { ...e, name: lib.name, monster: JSON.parse(JSON.stringify(lib)) } : e;
    }));
    alert(
      `Synced ${updatable.length} monster${updatable.length !== 1 ? 's' : ''} from the library`
      + (missing > 0 ? ` · ${missing} not found, left unchanged.` : '.')
    );
  }

  // ── Derived ───────────────────────────────────────────────────────────────

  const entries        = activeEncounter?.entries ?? [];
  const monsterEntries = entries.filter(e => e.type === 'monster');
  const playerEntries  = entries.filter(e => e.type === 'player');
  const totalXp        = encounterXp(entries);

  const counts = encounterCounts(entries);
  const addedParty = partyAddedCount(players, entries);
  const allPartyAdded = players.length > 0 && addedParty === players.length;
  const partyOpen = partyPickerOpen(partyPreference, players.length, addedParty);
  const addedMonsters = new Map();
  for (const e of monsterEntries) addedMonsters.set(e.sourceId, (addedMonsters.get(e.sourceId) || 0) + entryCount(e));
  const filteredMonsters = filterLibraryScope(monsters, filterScope, filterRole, recentMonsterIds).filter(m => {
    if (!m.name.toLowerCase().includes(search.toLowerCase().trim())) return false;
    if (filterType !== 'all' && m.type !== filterType) return false;
    if (!matchesCrFilter(m.cr, filterCr)) return false;
    return true;
  });

  const hasActiveFilters = search !== '' || filterType !== 'all' || filterCr !== 'all' || filterScope !== 'all' || filterRole !== 'all';
  function clearFilters() {
    setSearch(''); setFilterType('all'); setFilterCr('all'); setFilterScope('all'); setFilterRole('all');
  }

  return (
    <>
      {previewMonster && (
        <MonsterCard
          monster={previewMonster}
          onClose={() => setPreviewMonster(null)}
          onAdd={activeEncounter ? () => addMonster(previewMonster) : null}
          onEdit={(m, tab) => editMonster(m, tab)}
        />
      )}

      {monsterEditing !== null && (
        <Modal
          title={monsterEditing === 'new' ? 'New Monster' : `Edit ${monsterEditing?.name ?? 'Monster'}`}
          onClose={() => setMonsterEditing(null)}
        >
          <MonsterForm
            initial={monsterEditing === 'new' ? null : monsterEditing}
            initialTab={monsterEditTab}
            onSave={saveMonster}
            onClose={() => setMonsterEditing(null)}
          />
        </Modal>
      )}

      {playerEditing !== null && (
        <Modal
          title={playerEditing === 'new' ? 'New Character' : `Edit ${playerEditing?.name ?? 'Character'}`}
          onClose={() => setPlayerEditing(null)}
        >
          <PlayerForm
            initial={playerEditing === 'new' ? null : playerEditing}
            onSave={savePlayer}
            onClose={() => setPlayerEditing(null)}
          />
        </Modal>
      )}

      <div className="encounter-builder">

        {/* ── Col 1: Encounter list ── */}
        <section className="builder-column" aria-label="Encounters">
          <div className="builder-panel-heading">
            <span className="section-heading" style={{ margin: 0 }}>Encounters</span>
            <button className="btn btn-accent btn-sm" onClick={createEncounter}>+ New</button>
          </div>
          <div className="builder-scroll builder-encounter-scroll" ref={encounterScrollRef}>
            {encounters.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text3)', padding: '12px 0' }}>
                No encounters yet. Click + New to create one.
              </div>
            ) : (
              encounters.map(enc => (
                <EncounterItem
                  key={enc.id} enc={enc} active={enc.id === activeEncounterId}
                  onSelect={setActiveEncounterId} onRename={renameEncounter}
                  onDuplicate={duplicateEncounter} onDelete={deleteEncounter}
                />
              ))
            )}
          </div>
        </section>

        {/* ── Col 2: Library picker ── */}
        <section className="builder-column builder-library-column" aria-label="Library picker">
          {!activeEncounter ? (
            <div className="card">
              <div className="empty-state">
                <div className="empty-state-icon">⚔️</div>
                Create or select an encounter on the left to start building.
              </div>
            </div>
          ) : (
            <>
              {/* Player selection stays available, but does not push the monster search away. */}
              <div className="builder-party">
                <div className="builder-panel-heading builder-party-heading">
                  <SectionToggle open={partyOpen} controls="builder-party-picker" onToggle={() => setPartyPreference(partyOpen ? 'collapsed' : 'expanded')}>
                    <span>Party Members</span>
                    <span className={allPartyAdded ? 'tag tag-green' : 'tag tag-gray'}>{addedParty}/{players.length} added</span>
                  </SectionToggle>
                  <div className="builder-heading-actions">
                    <button className="btn btn-ghost btn-sm" disabled={addedParty === players.length} onClick={addAllPlayers}>+ Add All Players</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => setPlayerEditing('new')}>+ New Player</button>
                  </div>
                </div>
                <div id="builder-party-picker" className="builder-party-scroll" hidden={!partyOpen}>
                  {players.length === 0 ? (
                    <div className="card">
                      <div style={{ padding: '14px 16px' }}>
                        <span style={{ fontSize: 13, color: 'var(--text3)' }}>No players in your roster yet.</span>
                      </div>
                    </div>
                  ) : (
                    <div className="card">
                      {players.map(p => {
                        const added = entries.some(e => e.sourceId === p.id && e.type === 'player');
                        return (
                          <div className="list-row" key={p.id}>
                            <div className="combatant-dot dot-player" style={{ flexShrink: 0 }} />
                            <div className="list-row-main">
                              <div className="list-row-title">{p.name}</div>
                              <div className="list-row-sub">
                                {[p.playerName, p.ac != null && p.ac !== '' ? `AC ${p.ac}` : null, p.passivePerception != null && p.passivePerception !== '' ? `PP ${p.passivePerception}` : null].filter(Boolean).join(' · ')}
                              </div>
                            </div>
                            <button className="btn-icon" title="Edit player"
                              onClick={() => setPlayerEditing(p)}>
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                              </svg>
                            </button>
                            <button
                              className="btn btn-ghost btn-sm"
                              style={added ? { color: 'var(--text3)', cursor: 'default' } : {}}
                              onClick={() => !added && addPlayer(p)}
                              disabled={added}
                            >
                              {added ? '✓ Added' : '+ Add'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                </div>
              </div>
              {/* This toolbar stays outside the result scroller. */}
              <div className="builder-library-toolbar">
                <div className="builder-panel-heading">
                  <span className="section-heading" style={{ margin: 0 }}>Monster Library</span>
                  <button className="btn btn-ghost btn-sm" onClick={() => editMonster('new')}>+ New Monster</button>
                </div>
                <div className="builder-search-row">
                  <div className="search-bar">
                    <svg className="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" />
                    </svg>
                    <input type="text" aria-label="Search monsters" placeholder="Search monsters…" value={search} onChange={e => setSearch(e.target.value)} />
                  </div>
                  {hasActiveFilters && <button className="btn btn-ghost btn-sm" style={{ color: 'var(--accent)' }} onClick={clearFilters}>Clear</button>}
                </div>
                <div className="builder-filters">
                  <select aria-label="Challenge rating" value={filterCr} onChange={e => setFilterCr(e.target.value)}>
                    {CR_BRACKETS.map(b => <option key={b.value} value={b.value}>{b.label}</option>)}
                  </select>
                  <select aria-label="Monster type" value={filterType} onChange={e => setFilterType(e.target.value)}>
                    {allTypes.map(t => <option key={t} value={t}>{t === 'all' ? 'All Types' : t}</option>)}
                  </select>
                  <select aria-label="Monster library scope" value={filterScope} onChange={e => setFilterScope(e.target.value)}>
                    <option value="all">All Monsters</option><option value="custom">My Monsters</option><option value="recent">Recently Added</option>
                  </select>
                  <select aria-label="Monster role" value={filterRole} onChange={e => setFilterRole(e.target.value)}>
                    <option value="all">All Roles</option><option value="enemy">Enemies</option><option value="ally">Allies</option>
                  </select>
                </div>
              </div>
              <div className="builder-scroll builder-monster-scroll" ref={monsterScrollRef}>
                <div className="card">
                  {filteredMonsters.length === 0 ? (
                    <div className="empty-state" style={{ padding: 20 }}>{filterScope === 'recent' && !recentMonsterIds?.length ? 'Monsters you add will appear here.' : 'No monsters match your filters.'}</div>
                  ) : (
                    filteredMonsters.map(m => <LibraryMonsterRow key={activeEncounter.id + ':' + m.id}
                      monster={m} alreadyAdded={addedMonsters.get(m.id) || 0}
                      onPreview={setPreviewMonster} onEdit={editMonster} onAdd={addMonster} />)
                  )}
                </div>
              </div>
            </>
          )}
        </section>

        {/* ── Col 3: Active encounter summary ── */}
        <section className="builder-column builder-summary-column" aria-label="Active encounter">
          {activeEncounter && (
            <>
              <div className="builder-summary-header">
                <div className="builder-summary-title">
                  <span className="section-heading" style={{ margin: 0 }}>{activeEncounter.name}</span>
                  {totalXp > 0 && <span className="builder-xp">~{totalXp.toLocaleString()} XP</span>}
                </div>
                <div className="builder-summary-counts" aria-label="Combatant counts">
                  <span className="tag tag-blue">Players {counts.players}</span>
                  <span className="tag tag-red">Enemies {counts.enemies}</span>
                  <span className="tag tag-green">Allies {counts.allies}</span>
                </div>
                {monsterEntries.length > 0 && (
                  <button className="btn btn-ghost btn-sm" style={{ color: 'var(--accent)' }} onClick={syncActiveFromLibrary}
                    title="Pull the latest library stats into this encounter's monsters">🔄 Sync from Library</button>
                )}
              </div>
              <div className="builder-scroll builder-summary-scroll" ref={summaryScrollRef}>
                {entries.length === 0 ? (
                  <div className="card">
                    <div className="empty-state" style={{ padding: 28 }}>
                      <div className="empty-state-icon">⚔️</div>
                      Add monsters and players from the library.
                    </div>
                  </div>
                ) : (
                  <div className="card">
                    {playerEntries.length > 0 && <div className="builder-summary-party">
                      <SectionToggle open={!!summaryPartyOpen} controls="builder-summary-party" onToggle={() => setSummaryPartyOpen(v => !v)}>
                        <span>Party Members</span><span className="tag tag-blue">{counts.players}</span>
                      </SectionToggle>
                      <div id="builder-summary-party" hidden={!summaryPartyOpen}>
                        {playerEntries.map(e => (
                          <div className="list-row" key={e.id}>
                            <div className="combatant-dot dot-player" style={{ flexShrink: 0 }} />
                            <div className="list-row-main">
                              <div className="list-row-title">{e.name}</div>
                              <div className="list-row-sub">Player</div>
                            </div>
                            <button className="btn-icon danger" onClick={() => removeEntry(e.id)} aria-label={'Remove ' + e.name} title="Remove"><IconX /></button>
                          </div>
                        ))}
                      </div>
                    </div>}
                    {monsterEntries.map(e => {
                      const open  = !!strategyOpenIds[e.id];
                      const plans = countInstancePlans(e);
                      const libHas = hasStrategy(e.monster?.strategy);
                      return (
                        <div key={e.id} style={{ borderBottom: '1px solid var(--border)' }}>
                          <div className="list-row" style={{ borderBottom: 'none' }}>
                            <div className="combatant-dot dot-monster"
                              style={{ flexShrink: 0, ...(e.monster?.isAlly ? { background: 'var(--green)' } : {}) }} />
                            <div className="list-row-main" style={{ cursor: 'pointer' }}
                              onClick={() => setPreviewMonster(e.monster)}>
                              <div className="list-row-title">{e.name}</div>
                              <div className="list-row-sub">
                                {e.monster?.isAlly ? 'Ally · ' : ''}CR {crLabel(e.monster?.cr)} · {e.monster?.hp ?? '—'} HP · {e.monster?.ac ?? '—'} AC
                              </div>
                            </div>
                            <div className="list-row-right">
                              <div className="stepper">
                                <button className="stepper-btn" aria-label={'Remove one ' + e.name} onClick={() => changeCount(e.id, -1)}>−</button>
                                <span className="stepper-val">{entryCount(e)}</span>
                                <button className="stepper-btn" aria-label={'Add one ' + e.name} onClick={() => changeCount(e.id, +1)}>+</button>
                              </div>
                            </div>
                            <button className="btn-icon danger" onClick={() => removeEntry(e.id)} title="Remove"><IconX /></button>
                          </div>
                          <button
                            type="button"
                            onClick={() => toggleEntryStrategy(e.id)}
                            style={{
                              display: 'flex', alignItems: 'center', gap: 6, width: '100%',
                              padding: '0 12px 8px 30px', border: 'none', background: 'none', cursor: 'pointer',
                              fontFamily: 'DM Sans, sans-serif', fontSize: 11, fontWeight: 600,
                              color: open ? 'var(--accent)' : 'var(--text3)',
                            }}
                            title="Library strategy and per-creature plans for this encounter"
                          >
                            <IconStrategy />
                            Strategy
                            {libHas && <span style={{ fontWeight: 400 }}>· library</span>}
                            {plans > 0 && <span style={{ fontWeight: 400 }}>· {plans} plan{plans !== 1 ? 's' : ''}</span>}
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                              strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
                              style={{ marginLeft: 'auto', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }}>
                              <polyline points="6 9 12 15 18 9" />
                            </svg>
                          </button>
                          {open && (
                            <EntryStrategyPanel
                              entry={e}
                              onChangeInstance={setInstanceStrategy}
                              onEditLibrary={() => {
                                const lib = monsters.find(m => m.id === e.sourceId) ?? e.monster;
                                editMonster(lib, 'Strategy');
                              }}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="builder-summary-footer">
                <div className="builder-summary-total">
                  <span>{counts.total} combatant{counts.total !== 1 ? 's' : ''}</span>
                  {entries.length > 0 && <button className="btn btn-ghost btn-sm" style={{ color: 'var(--accent)' }} onClick={clearEntries}>Clear all</button>}
                </div>
                {combatActive && <div className="builder-live-note">Combat in progress{combatName ? ' · ' + combatName : ''}</div>}
                <button type="button" className="btn btn-accent btn-full" disabled={!combatActive && counts.total === 0}
                  onClick={() => onRunEncounter(activeEncounter)}>{combatActive ? 'Resume Combat' : 'Run Encounter'}</button>
              </div>
            </>
          )}
        </section>

      </div>
    </>
  );
}
