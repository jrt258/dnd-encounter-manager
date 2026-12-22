import { useState, useMemo, Fragment } from 'react';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { filterLibraryScope } from '../utils/encounterBuilder';
import MonsterForm from '../components/MonsterForm';
import Modal from '../components/Modal';
import SpellcastingBlock from '../components/SpellcastingBlock';
import AttacksBlock from '../components/AttacksBlock';
import RechargeBlock from '../components/RechargeBlock';
import MonsterTraitsBlock from '../components/MonsterTraitsBlock';
import AbilityGrid from '../components/AbilityGrid';
import FormattedText from '../components/FormattedText';
import StrategyView, { CollapsibleSection } from '../components/StrategyBlock';
import { uid, hasDefenses, speedText, hasStrategy } from '../utils/helpers';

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

function crNumber(cr) {
  if (cr === undefined || cr === '' || cr === null) return -1;
  if (String(cr) === '0.125') return 0.125;
  if (String(cr) === '0.25')  return 0.25;
  if (String(cr) === '0.5')   return 0.5;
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

function SortIcon({ col, sortCol, sortDir }) {
  if (sortCol !== col) return <span style={{ opacity: 0.3, marginLeft: 4 }}>↕</span>;
  return <span style={{ marginLeft: 4 }}>{sortDir === 'asc' ? '↑' : '↓'}</span>;
}

const DEFAULT_FILTERS = {
  search: '', filterType: 'all', filterCr: 'all', filterScope: 'all', filterRole: 'all',
};

export default function MonsterLibrary({ monsters, setMonsters, externalEditing, setExternalEditing }) {
  const [filters, setFilters] = useLocalStorage('dnd_monster_library_filters', DEFAULT_FILTERS);
  const { search, filterType, filterCr, filterScope, filterRole } = { ...DEFAULT_FILTERS, ...filters };
  const [sort, setSort] = useLocalStorage('dnd_monster_library_sort', { col: 'name', dir: 'asc' });
  const sortCol = filterScope === 'recent' ? sort.recentCol ?? 'recent' : sort.col;
  const sortDir = filterScope === 'recent' ? sort.recentDir ?? 'asc' : sort.dir;
  const [recentIds] = useLocalStorage('dnd_builder_recent_monsters', []);
  const [editing, setEditing] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const [editTab, setEditTab] = useState('Stats');   // tab the edit form opens on
  function changeFilter(key, value) {
    setFilters(prev => ({ ...DEFAULT_FILTERS, ...prev, [key]: value }));
  }

  const allTypes = useMemo(() => {
    const types = [...new Set(monsters.map(m => m.type).filter(Boolean))].sort();
    return ['all', ...types];
  }, [monsters]);

  const effectiveEditing = externalEditing ?? editing;
  const setEffectiveEditing = (val, tab = 'Stats') => {
    if (setExternalEditing) setExternalEditing(val);
    setEditing(val);
    setEditTab(tab);
  };

  function handleSort(col) {
    const dir = sortCol === col && sortDir === 'asc' ? 'desc' : 'asc';
    setSort(prev => filterScope === 'recent' ? { ...prev, recentCol: col, recentDir: dir } : { ...prev, col, dir });
  }

  // Build an editable copy of a monster. It has no id yet (one is assigned on save),
  // is never flagged as an SRD default, and gets fresh ids on attacks/spells so the
  // copy shares nothing with the original.
  function startClone(monster) {
    const copy = JSON.parse(JSON.stringify(monster));
    delete copy.id;
    delete copy.isDefault;
    setEffectiveEditing({
      ...copy,
      name: `${monster.name} (Copy)`,
      attacks: (copy.attacks ?? []).map(a => ({
        ...a,
        id: uid(),
        extraDamage: (a.extraDamage ?? []).map(p => ({ ...p, id: uid() })),
      })),
      spells: (copy.spells ?? []).map(s => ({ ...s, id: uid() })),
      rechargeAbilities: (copy.rechargeAbilities ?? []).map(r => ({ ...r, id: uid() })),
      isClone: true,
    });
  }

  function saveMonster(data) {
    if (effectiveEditing === 'new') {
      setMonsters(prev => [...prev, { ...data, id: Date.now().toString() }]);
    } else if (effectiveEditing?.isClone) {
      const { isClone, ...rest } = data;
      setMonsters(prev => [...prev, { ...rest, id: uid(), isDefault: false }]);
    } else if (effectiveEditing?.isDefault) {
      // Save with the original default ID so App.jsx's merge logic suppresses the default entry
      setMonsters(prev => [...prev, { ...data, id: effectiveEditing.id, isDefault: false }]);
    } else {
      setMonsters(prev => prev.map(m => m.id === effectiveEditing.id ? { ...effectiveEditing, ...data } : m));
    }
    setEffectiveEditing(null);
  }

  function deleteMonster(id) {
    if (!confirm('Delete this monster?')) return;
    setMonsters(prev => prev.filter(m => m.id !== id));
    if (expanded === id) setExpanded(null);
  }

  const filtered = filterLibraryScope(monsters, filterScope, filterRole, recentIds)
    .filter(m => {
      if (!m.name.toLowerCase().includes(search.toLowerCase())) return false;
      if (filterType !== 'all' && m.type !== filterType) return false;
      if (!matchesCrFilter(m.cr, filterCr)) return false;
      return true;
    })
    .sort((a, b) => {
      if (sortCol === 'recent') return 0; // Keep the shared recent-add order.
      let va, vb;
      if (sortCol === 'cr')   { va = crNumber(a.cr); vb = crNumber(b.cr); }
      else if (sortCol === 'hp' || sortCol === 'ac') { va = a[sortCol] ?? 0; vb = b[sortCol] ?? 0; }
      else { va = (a[sortCol] ?? '').toLowerCase(); vb = (b[sortCol] ?? '').toLowerCase(); }
      if (va < vb) return sortDir === 'asc' ? -1 : 1;
      if (va > vb) return sortDir === 'asc' ?  1 : -1;
      return 0;
    });

  const hasActiveFilters = filterType !== 'all' || filterCr !== 'all' || search !== '' || filterScope !== 'all' || filterRole !== 'all';

  return (
    <div className="monster-library-view">
      {/* ── Toolbar ── */}
      <div className="monster-library-toolbar">
        <div className="gap-row" style={{ marginBottom: 10 }}>
          <div className="search-bar" style={{ flex: 1 }}>
            <svg className="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" />
            </svg>
            <input
              type="text"
              aria-label="Search monsters"
              placeholder="Search monsters…"
              value={search}
              onChange={e => changeFilter('search', e.target.value)}
            />
          </div>
          <span style={{ fontSize: 12, color: 'var(--text3)', flexShrink: 0 }}>
            {filtered.length} of {monsters.length}
          </span>
          {hasActiveFilters && (
            <button
              className="btn btn-ghost btn-sm"
              style={{ color: 'var(--accent)', flexShrink: 0 }}
              onClick={() => setFilters(DEFAULT_FILTERS)}
            >
              Clear filters
            </button>
          )}
        </div>

        <div className="builder-filters monster-library-filters">
          <select aria-label="Challenge rating" value={filterCr} onChange={e => changeFilter('filterCr', e.target.value)}>
            {CR_BRACKETS.map(b => <option key={b.value} value={b.value}>{b.label}</option>)}
          </select>
          <select aria-label="Monster type" value={filterType} onChange={e => changeFilter('filterType', e.target.value)}>
            {allTypes.map(t => <option key={t} value={t}>{t === 'all' ? 'All Types' : t}</option>)}
          </select>
          <select aria-label="Monster library scope" value={filterScope} onChange={e => changeFilter('filterScope', e.target.value)}>
            <option value="all">All Monsters</option><option value="custom">My Monsters</option><option value="recent">Recently Added</option>
          </select>
          <select aria-label="Monster role" value={filterRole} onChange={e => changeFilter('filterRole', e.target.value)}>
            <option value="all">All Roles</option><option value="enemy">Enemies</option><option value="ally">Allies</option>
          </select>
          {filterScope === 'recent' && sortCol !== 'recent' && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSort(prev => ({ ...prev, recentCol: 'recent' }))}>Sort by recency</button>}
        </div>
      </div>

      {/* ── Table ── */}
      <div className="monster-library-table-scroll">
      {filtered.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            <div className="empty-state-icon">🐉</div>
            {monsters.length === 0
              ? 'No monsters yet. Add one to get started.'
              : filterScope === 'recent' && !recentIds?.length ? 'Monsters you add to encounters will appear here.' : 'No monsters match your filters.'}
          </div>
        </div>
      ) : (
        <div className="card monster-library-table-card">
          <table className="data-table">
            <thead>
              <tr>
                <th onClick={() => handleSort('name')} className={sortCol === 'name' ? 'sorted' : ''}>
                  Name <SortIcon col="name" sortCol={sortCol} sortDir={sortDir} />
                </th>
                <th onClick={() => handleSort('type')} className={sortCol === 'type' ? 'sorted' : ''}>
                  Type <SortIcon col="type" sortCol={sortCol} sortDir={sortDir} />
                </th>
                <th onClick={() => handleSort('cr')} className={sortCol === 'cr' ? 'sorted' : ''} style={{ textAlign: 'center' }}>
                  CR <SortIcon col="cr" sortCol={sortCol} sortDir={sortDir} />
                </th>
                <th onClick={() => handleSort('hp')} className={sortCol === 'hp' ? 'sorted' : ''} style={{ textAlign: 'center' }}>
                  HP <SortIcon col="hp" sortCol={sortCol} sortDir={sortDir} />
                </th>
                <th onClick={() => handleSort('ac')} className={sortCol === 'ac' ? 'sorted' : ''} style={{ textAlign: 'center' }}>
                  AC <SortIcon col="ac" sortCol={sortCol} sortDir={sortDir} />
                </th>
                <th style={{ width: 110 }}></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(m => (
                <Fragment key={m.id}>
                  <tr
                    key={m.id}
                    className={expanded === m.id ? 'expanded-row' : ''}
                    onClick={() => setExpanded(expanded === m.id ? null : m.id)}
                  >
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <div className="table-name">{m.name}</div>
                        {m.isDefault && (
                          <span className="tag tag-blue" style={{ fontSize: 9 }}>SRD</span>
                        )}
                        {m.isAlly && (
                          <span className="tag tag-green" style={{ fontSize: 9 }}>Ally</span>
                        )}
                      </div>
                      {m.size && <div className="table-sub">{m.size}</div>}
                    </td>
                    <td><span className="tag tag-gray">{m.type || 'Monster'}</span></td>
                    <td style={{ textAlign: 'center' }}><span className="table-mono">{crLabel(m.cr)}</span></td>
                    <td style={{ textAlign: 'center' }}><span className="tag tag-red mono">{m.hp ?? '—'}</span></td>
                    <td style={{ textAlign: 'center' }}><span className="tag tag-gray mono">{m.ac ?? '—'}</span></td>
                    <td>
                      <div className="table-actions" onClick={e => e.stopPropagation()}>
                        <button className="btn-icon" title="Edit" onClick={() => setEffectiveEditing(m)}>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                          </svg>
                        </button>
                        <button className="btn-icon" title="Clone" onClick={() => startClone(m)}>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                          </svg>
                        </button>
                        {!m.isDefault && (
                          <button className="btn-icon danger" title="Delete" onClick={() => deleteMonster(m.id)}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="3 6 5 6 21 6" />
                              <path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /><path d="M9 6V4h6v2" />
                            </svg>
                          </button>
                        )}
                        <button type="button" className="btn-icon" aria-label={`${expanded === m.id ? 'Collapse' : 'Preview'} ${m.name}`}
                          aria-expanded={expanded === m.id} onClick={() => setExpanded(expanded === m.id ? null : m.id)}>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none"
                            stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
                            style={{ transform: expanded === m.id ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}>
                            <polyline points="6 9 12 15 18 9" />
                          </svg>
                        </button>
                      </div>
                    </td>
                  </tr>

                  {expanded === m.id && (
                    <tr className="table-expand-row" key={`${m.id}-expand`}>
                      <td colSpan={6}>
                        <div className="table-expand-content">
                          {/* Two independent columns, like a printed stat block: stats on the
                              left, actions on the right. Each stacks on its own so a long
                              attack list doesn't leave a gap under the ability scores. */}
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, alignItems: 'start' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>
                            <div style={{ fontSize: 12, color: 'var(--text2)', lineHeight: 1.6 }}>
                              <span style={{ fontWeight: 700, color: 'var(--text)' }}>Speed </span>
                              {speedText(m)}
                            </div>
                            {m.abilities && (
                              <div>
                                <div className="section-heading" style={{ marginTop: 0 }}>Ability Scores</div>
                                <AbilityGrid abilities={m.abilities} saves={m.saves} showSaves />
                              </div>
                            )}
                            {hasDefenses(m) && (
                              <div>
                                <div className="section-heading" style={{ marginTop: 0 }}>Skills &amp; Defenses</div>
                                <MonsterTraitsBlock monster={m} />
                              </div>
                            )}
                            {m.notes && (
                              <div>
                                <div className="section-heading" style={{ marginTop: 0 }}>Notes</div>
                                <FormattedText text={m.notes} fontSize={12} />
                              </div>
                            )}
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>
                            {(m.attacks?.length > 0 || m.multiattack) && (
                              <div>
                                <div className="section-heading" style={{ marginTop: 0 }}>Attacks</div>
                                <AttacksBlock attacks={m.attacks ?? []} multiattack={m.multiattack} ownerName={m.name} spells={m.spells ?? []} spellcasting={m.spellcasting} />
                              </div>
                            )}
                            {m.rechargeAbilities?.length > 0 && (
                              <div>
                                <div className="section-heading" style={{ marginTop: 0 }}>Recharge Abilities</div>
                                <RechargeBlock abilities={m.rechargeAbilities} />
                              </div>
                            )}
                            {m.spells?.length > 0 && (
                              <div>
                                <div className="section-heading" style={{ marginTop: 0 }}>Spellcasting</div>
                                <SpellcastingBlock spellcasting={m.spellcasting} spells={m.spells} multiattack={m.multiattack} />
                              </div>
                            )}
                          </div>
                          </div>

                          {/* Strategy — full width under the stat block, collapsed by default */}
                          <div style={{ marginTop: 20 }}>
                            <CollapsibleSection
                              title="Strategy"
                              badges={!hasStrategy(m.strategy) && (
                                <span style={{ fontSize: 11, color: 'var(--text3)' }}>None yet</span>
                              )}
                              actions={
                                <button className="btn btn-ghost btn-sm" style={{ fontSize: 11, padding: '2px 8px' }}
                                  onClick={() => setEffectiveEditing(m, 'Strategy')}>
                                  {hasStrategy(m.strategy) ? 'Edit' : '+ Add strategy'}
                                </button>
                              }
                            >
                              <StrategyView
                                strategy={m.strategy}
                                emptyText="No strategy yet. Use + Add strategy to write how this monster fights."
                              />
                            </CollapsibleSection>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </div>

      {effectiveEditing !== null && (
        <Modal
          title={
            effectiveEditing === 'new' ? 'New Monster'
              : effectiveEditing.isClone ? 'Clone Monster'
              : `Edit ${effectiveEditing.name}`
          }
          onClose={() => setEffectiveEditing(null)}
        >
          <MonsterForm
            initial={effectiveEditing === 'new' ? null : effectiveEditing}
            initialTab={editTab}
            onSave={saveMonster}
            onClose={() => setEffectiveEditing(null)}
          />
        </Modal>
      )}
    </div>
  );
}
