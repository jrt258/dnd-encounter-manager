import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_ADD_BATCH, entryCount, encounterCounts, batchQuantity, addMonsterBatch, partyAddedCount, partyPickerOpen, rememberRecentMonster, filterLibraryScope, builderLaunchAction } from '../src/utils/encounterBuilder.js'

const zombie = { id: 'z', name: 'Zombie', hp: 22, isDefault: true }
const ally = { id: 'a', name: 'Friend', isAlly: true }
const player = { id: 'pc' }
const group = { id: 'e1', type: 'monster', sourceId: zombie.id, count: 6, monster: zombie, instanceStrategies: { 0: 'Ambush' } }
const playerEntry = { id: 'e2', type: 'player', sourceId: player.id }

test('counts grouped monsters, allies and players as individuals and supports legacy missing quantities', () => {
  assert.deepEqual(encounterCounts([group, playerEntry, { type: 'monster', monster: ally, count: 3 }]), { players: 1, enemies: 6, allies: 3, total: 10 })
  assert.deepEqual(encounterCounts([{ type: 'monster', monster: zombie }, { ...playerEntry, count: 100 }]), { players: 1, enemies: 1, allies: 0, total: 2 })
  assert.equal(entryCount({ type: 'monster', count: '5' }), 5)
})

test('bulk add preserves existing groups, strategy notes, snapshot, and unrelated players', () => {
  const entries = [group, playerEntry]
  const result = addMonsterBatch(entries, { ...zombie, hp: 99 }, 4, 'unused-id')
  assert.equal(result[0].id, group.id)
  assert.equal(result[0].count, 10)
  assert.equal(result[0].monster, zombie)
  assert.equal(result[0].instanceStrategies, group.instanceStrategies)
  assert.equal(result[1], playerEntry)
  assert.equal(group.count, 6)
  assert.equal(addMonsterBatch(entries, ally, 3, 'new-id')[2].count, 3)
})

test('batch quantities enforce integers and per-add limits, invalid values do not mutate entries', () => {
  for (const n of [0, '', -1, 2.5, Infinity, MAX_ADD_BATCH + 1, NaN]) {
    assert.equal(batchQuantity(n), 0)
    assert.equal(addMonsterBatch([group], zombie, n, 'x')[0], group)
  }
  assert.equal(batchQuantity('6'), 6)
  assert.equal(batchQuantity(MAX_ADD_BATCH), MAX_ADD_BATCH)
})

test('party picker auto-collapses only when all current roster members are added; manual choice wins', () => {
  assert.equal(partyAddedCount([player, { id: 'pc2' }], [playerEntry, { ...playerEntry }, group]), 1)
  assert.equal(partyPickerOpen('auto', 2, 1), true)
  assert.equal(partyPickerOpen('auto', 2, 2), false)
  assert.equal(partyPickerOpen('auto', 0, 0), true)
  assert.equal(partyPickerOpen('expanded', 2, 2), true)
  assert.equal(partyPickerOpen('collapsed', 2, 1), false)
})

test('recent monsters are deduplicated, capped, and appear newest first in recent scope', () => {
  assert.deepEqual(rememberRecentMonster(['a', 'z', 'b'], 'z'), ['z', 'a', 'b'])
  assert.equal(rememberRecentMonster(Array.from({ length: 40 }, (_, i) => String(i)), 'new').length, 30)
  assert.deepEqual(filterLibraryScope([zombie, ally], 'recent', 'all', ['a', 'missing', 'z']).map(m => m.id), ['a', 'z'])
  assert.deepEqual(filterLibraryScope([zombie, ally], 'custom', 'all', []), [ally])
  assert.deepEqual(filterLibraryScope([zombie, ally], 'all', 'enemy', []), [zombie])
  assert.deepEqual(filterLibraryScope([zombie, ally], 'recent', 'ally', ['a', 'z']), [ally])
})

test('direct launch never replaces a live combat and ignores empty encounters', () => {
  const encounter = { entries: [group] }
  assert.equal(builderLaunchAction('select', encounter), 'run')
  assert.equal(builderLaunchAction('initiative', encounter), 'run')
  assert.equal(builderLaunchAction('select', { entries: [] }), 'disabled')
  assert.equal(builderLaunchAction('combat', encounter), 'resume')
  assert.equal(builderLaunchAction('combat', { entries: [] }), 'resume')
})
