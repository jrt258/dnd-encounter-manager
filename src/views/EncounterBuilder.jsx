import { useState, useMemo } from 'react';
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

// ─── Filter Pill ──────────────────────────────────────────────────────────────

function FilterPill({ label, active, onClick }) {
  return (
    <button onClick={onClick} style={{
      padding: '4px 10px', borderRadius: 99,
      border: `1.5px solid ${active ? 'var(--accent)' : 'var(--border-strong)'}`,
      background: active ? 'var(--accent-bg)' : 'var(--surface)',
      color: active ? 'var(--accent-text)' : 'var(--text2)',
      fontFamily: 'DM Sans, sans-serif', fontSize: 11, fontWeight: 600,
      cursor: 'pointer', whiteSpace: 'nowrap', transition: 'all 0.12s',
    }}>
      {label}
    </button>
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

  const monsterCount = enc.entries.filter(e => e.type === 'monster' && !e.monster?.isAlly).reduce((s, e) => s + (e.count || 1), 0);
  const allyCount    = enc.entries.filter(e => e.type === 'monster' && e.monster?.isAlly).reduce((s, e) => s + (e.count || 1), 0);
  const playerCount  = enc.entries.filter(e => e.type === 'player').length;
  const hasContent   = monsterCount > 0 || allyCount > 0 || playerCount > 0;
  const parts = [];
  if (monsterCount > 0) parts.push(`${monsterCount} monster${monsterCount !== 1 ? 's' : ''}`);
  if (allyCount > 0)    parts.push(`${allyCount} ${allyCount !== 1 ? 'allies' : 'ally'}`);
  if (playerCount > 0)  parts.push(`${playerCount} player${playerCount !== 1 ? 's' : ''}`);

  return (
    <div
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
}) {
  const [search, setSearch]         = useState('');
  const [filterType, setFilterType] = useState('all');
  const [filterCr, setFilterCr]     = useState('all');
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

  function addMonster(monster) {
    updateEntries(entries => {
      const existing = entries.find(e => e.sourceId === monster.id && e.type === 'monster');
      if (existing) return entries.map(e => e.id === existing.id ? { ...e, count: (e.count || 1) + 1 } : e);
      return [...entries, { id: uid(), sourceId: monster.id, type: 'monster', name: monster.name, count: 1, monster }];
    });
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
        .map(e => e.id === id ? { ...e, count: Math.max(0, (e.count || 1) + delta) } : e)
        .filter(e => e.count > 0)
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

  const filteredMonsters = monsters.filter(m => {
    if (!m.name.toLowerCase().includes(search.toLowerCase())) return false;
    if (filterType !== 'all' && m.type !== filterType) return false;
    if (!matchesCrFilter(m.cr, filterCr)) return false;
    return true;
  });

  const hasActiveFilters = search !== '' || filterType !== 'all' || filterCr !== 'all';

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

      <div style={{ display: 'grid', gridTemplateColumns: '260px 1fr 300px', gap: 16, alignItems: 'start' }}>

        {/* ── Col 1: Encounter list ── */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <span className="section-heading" style={{ margin: 0 }}>Encounters</span>
            <button className="btn btn-accent btn-sm" onClick={createEncounter}>+ New</button>
          </div>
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

        {/* ── Col 2: Library picker ── */}
        <div>
          {!activeEncounter ? (
            <div className="card">
              <div className="empty-state">
                <div className="empty-state-icon">⚔️</div>
                Create or select an encounter on the left to start building.
              </div>
            </div>
          ) : (
            <>
              {/* Players */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <span className="section-heading" style={{ margin: 0 }}>Party Members</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button className="btn btn-ghost btn-sm" disabled={!players.some(p => !entries.some(e => e.type === 'player' && e.sourceId === p.id))} onClick={addAllPlayers}>+ Add All Players</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setPlayerEditing('new')}>+ New Player</button>
                </div>
              </div>
              {players.length === 0 ? (
                <div className="card" style={{ marginBottom: 16 }}>
                  <div style={{ padding: '14px 16px' }}>
                    <span style={{ fontSize: 13, color: 'var(--text3)' }}>No players in your roster yet.</span>
                  </div>
                </div>
              ) : (
                <div className="card" style={{ marginBottom: 16 }}>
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

              {/* Monsters */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <span className="section-heading" style={{ margin: 0 }}>Monster Library</span>
                <button className="btn btn-ghost btn-sm" onClick={() => editMonster('new')}>+ New Monster</button>
              </div>

              <div style={{ marginBottom: 10 }}>
                <div style={{ display: 'flex', gap: 8, marginBottom: 8, alignItems: 'center' }}>
                  <div className="search-bar" style={{ flex: 1 }}>
                    <svg className="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" />
                    </svg>
                    <input type="text" placeholder="Search monsters…" value={search} onChange={e => setSearch(e.target.value)} />
                  </div>
                  {hasActiveFilters && (
                    <button className="btn btn-ghost btn-sm" style={{ color: 'var(--accent)', flexShrink: 0 }}
                      onClick={() => { setSearch(''); setFilterType('all'); setFilterCr('all'); }}>
                      Clear
                    </button>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 6 }}>
                  {CR_BRACKETS.map(b => (
                    <FilterPill key={b.value} label={b.label} active={filterCr === b.value}
                      onClick={() => setFilterCr(filterCr === b.value ? 'all' : b.value)} />
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {allTypes.map(t => (
                    <FilterPill key={t} label={t === 'all' ? 'All Types' : t} active={filterType === t}
                      onClick={() => setFilterType(filterType === t ? 'all' : t)} />
                  ))}
                </div>
              </div>

              <div className="card">
                {filteredMonsters.length === 0 ? (
                  <div className="empty-state" style={{ padding: 20 }}>No monsters match your filters.</div>
                ) : (
                  filteredMonsters.map(m => (
                    <div className="list-row" key={m.id} style={{ cursor: 'pointer' }}
                      onClick={() => setPreviewMonster(m)}>
                      <div className="combatant-dot dot-monster"
                        style={{ flexShrink: 0, ...(m.isAlly ? { background: 'var(--green)' } : {}) }} />
                      <div className="list-row-main">
                        <div className="list-row-title">{m.name}</div>
                        <div className="list-row-sub">
                          {m.isAlly ? 'Ally · ' : ''}{m.type || 'Monster'}
                          {m.cr !== undefined && m.cr !== '' ? ` · CR ${crLabel(m.cr)}` : ''}
                          {` · ${m.hp ?? '—'} HP · ${m.ac ?? '—'} AC`}
                        </div>
                      </div>
                      <button className="btn-icon" title="Edit monster"
                        onClick={e => { e.stopPropagation(); editMonster(m); }}>
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                        </svg>
                      </button>
                      <button className="btn btn-ghost btn-sm"
                        onClick={e => { e.stopPropagation(); addMonster(m); }}>
                        + Add
                      </button>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>

        {/* ── Col 3: Active encounter summary ── */}
        <div style={{ position: 'sticky', top: 20 }}>
          {activeEncounter && (
            <>
              <div className="section-heading" style={{ marginTop: 0 }}>
                {activeEncounter.name}
                {totalXp > 0 && (
                  <span style={{ float: 'right', fontWeight: 400, textTransform: 'none', letterSpacing: 0, color: 'var(--amber-text)' }}>
                    ~{totalXp.toLocaleString()} XP
                  </span>
                )}
              </div>
              {monsterEntries.length > 0 && (
                <div style={{ marginBottom: 10 }}>
                  <button className="btn btn-ghost btn-sm" style={{ color: 'var(--accent)' }}
                    onClick={syncActiveFromLibrary}
                    title="Pull the latest library stats into this encounter's monsters">
                    🔄 Sync from Library
                  </button>
                </div>
              )}
              {entries.length === 0 ? (
                <div className="card">
                  <div className="empty-state" style={{ padding: 28 }}>
                    <div className="empty-state-icon">⚔️</div>
                    Add monsters and players from the library.
                  </div>
                </div>
              ) : (
                <div className="card">
                  {playerEntries.map(e => (
                    <div className="list-row" key={e.id}>
                      <div className="combatant-dot dot-player" style={{ flexShrink: 0 }} />
                      <div className="list-row-main">
                        <div className="list-row-title">{e.name}</div>
                        <div className="list-row-sub">Player</div>
                      </div>
                      <button className="btn-icon danger" onClick={() => removeEntry(e.id)} title="Remove"><IconX /></button>
                    </div>
                  ))}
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
                              <button className="stepper-btn" onClick={() => changeCount(e.id, -1)}>−</button>
                              <span className="stepper-val">{e.count}</span>
                              <button className="stepper-btn" onClick={() => changeCount(e.id, +1)}>+</button>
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
                  <div style={{ padding: '10px 12px', borderTop: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 12, color: 'var(--text3)' }}>
                      {entries.length} combatant{entries.length !== 1 ? 's' : ''}
                    </span>
                    <button className="btn btn-ghost btn-sm" style={{ color: 'var(--accent)' }} onClick={clearEntries}>
                      Clear all
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

      </div>
    </>
  );
}
