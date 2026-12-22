import { wholePositive } from './combatTracking.js'

export const MAX_ADD_BATCH = 100

export function entryCount(entry) {
  return entry.type === 'player' ? 1 : wholePositive(entry.count) || 1
}

export function encounterCounts(entries) {
  const counts = { players: 0, enemies: 0, allies: 0, total: 0 }
  for (const entry of entries) {
    const count = entryCount(entry)
    if (entry.type === 'player') counts.players += 1
    else if (entry.type === 'monster') counts[entry.monster?.isAlly ? 'allies' : 'enemies'] += count
    else continue
    counts.total += count
  }
  return counts
}

export function batchQuantity(value) {
  const qty = wholePositive(value)
  return qty <= MAX_ADD_BATCH ? qty : 0
}

// Append to an existing monster group instead of replacing its snapshot or
// per-instance plans. A new group gets a fresh ID like a single add.
export function addMonsterBatch(entries, monster, quantity, newId) {
  const qty = batchQuantity(quantity)
  if (!qty) return entries
  const existing = entries.find(e => e.type === 'monster' && e.sourceId === monster.id)
  if (existing) return entries.map(e => e.id === existing.id ? { ...e, count: entryCount(e) + qty } : e)
  return [...entries, { id: newId, sourceId: monster.id, type: 'monster', name: monster.name, count: qty, monster }]
}

export function partyAddedCount(players, entries) {
  const addedIds = new Set(entries.filter(e => e.type === 'player').map(e => e.sourceId))
  return players.filter(p => addedIds.has(p.id)).length
}

export function partyPickerOpen(preference, rosterCount, addedCount) {
  if (preference === 'expanded') return true
  if (preference === 'collapsed') return false
  return rosterCount === 0 || addedCount < rosterCount
}

export function rememberRecentMonster(recent, id) {
  return [id, ...(Array.isArray(recent) ? recent : []).filter(x => x !== id)].slice(0, 30)
}

export function filterLibraryScope(monsters, scope, role, recent) {
  const ids = Array.isArray(recent) ? recent : []
  const filtered = monsters.filter(m =>
    (role === 'all' || (role === 'ally' ? !!m.isAlly : !m.isAlly)) &&
    (scope === 'all' || (scope === 'custom' ? !m.isDefault : ids.includes(m.id)))
  )
  return scope === 'recent' ? filtered.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)) : filtered
}

// A live combat takes precedence over any builder selection: it can be resumed,
// never implicitly replaced. Setup is allowed only for a nonempty encounter.
export function builderLaunchAction(screen, encounter) {
  if (screen === 'combat') return 'resume'
  return encounter?.entries?.length ? 'run' : 'disabled'
}
