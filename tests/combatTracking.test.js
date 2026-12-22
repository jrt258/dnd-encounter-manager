import test from 'node:test'
import assert from 'node:assert/strict'
import { playerDetails, updatePlayerSnapshots, isDefeated, turnContext, makeExpiration, expireAtBoundary, forwardTurn, applyHealth, canUndoHealth, groupCombatLog, currentTurnHealthTotals, combatantDisplayRows } from '../src/utils/combatTracking.js'

const player = { id: 'p', type: 'player', name: 'PC', conditions: [] }
const enemy = { id: 'm', type: 'monster', name: 'Wolf', maxHp: 20, damage: 0, tempHp: 0, conditions: [] }
const third = { ...enemy, id: 'other', name: 'Other' }
const current = turnContext(player, 1)

test('legacy player details and encounter identity are preserved but combat stats are excluded from the simplified form', () => {
  const legacy = { id: 'p', name: 'Name', playerName: 'Person', ac: 16, hp: 40, abilities: { dex: 18 }, notes: 'Note' }
  assert.deepEqual(playerDetails(legacy), { name: 'Name', playerName: 'Person', ac: 16, passivePerception: '', notes: 'Note' })
  const entries = [{ id: 'entry', type: 'player', sourceId: 'p', player: legacy, name: 'Name' }, { id: 'monster', type: 'monster', monster: enemy }]
  const changed = updatePlayerSnapshots([{ id: 'enc', entries }], { id: 'p', name: 'New', ac: 17 })
  assert.equal(changed[0].entries[0].id, 'entry')
  assert.equal(changed[0].entries[0].player.hp, 40)
  assert.equal(changed[0].entries[0].player.ac, 17)
  assert.equal(changed[0].entries[0].name, 'New')
  assert.equal(changed[0].entries[1], entries[1])
})

test('PC health is logged without adding HP data, including healing', () => {
  for (const kind of ['damage', 'healing', 'temp']) {
    const result = applyHealth(player, kind, 7)
    assert.equal(result.combatant, player)
    assert.equal(result.amount, 7)
    assert.equal(result.before, null)
  }
  assert.equal(isDefeated({ ...player, maxHp: 0, damage: 0 }), false)
})

test('damage respects temp HP and overkill; healing caps at missing HP', () => {
  const first = applyHealth({ ...enemy, tempHp: 4 }, 'damage', 10)
  assert.deepEqual(first.after, { damage: 6, tempHp: 0 })
  assert.equal(first.amount, 10)
  const second = applyHealth(first.combatant, 'damage', 100)
  assert.equal(second.after.damage, 20)
  assert.equal(second.amount, 100)
  const heal = applyHealth(second.combatant, 'healing', 100)
  assert.equal(heal.after.damage, 0)
  assert.equal(heal.amount, 20)
  assert.equal(applyHealth(enemy, 'healing', 5).amount, 0)
  assert.equal(applyHealth(enemy, 'damage', -2), null)
  assert.equal(applyHealth(enemy, 'damage', 1.5), null)
  assert.equal(applyHealth(enemy, 'damage', ''), null)
})

test('next own turn start/end never expires during a creature’s current turn', () => {
  const start = makeExpiration({ mode: 'start-own' }, 'p', current)
  const end = makeExpiration({ mode: 'end-own' }, 'p', current)
  assert.deepEqual(start, { mode: 'start-own', phase: 'start', targetId: 'p', round: 2 })
  assert.deepEqual(end, { mode: 'end-own', phase: 'end', targetId: 'p', round: 2 })
  const list = [{ ...player, conditions: [{ id: 'prone', expiration: start }, { id: 'stunned', expiration: end }] }]
  assert.equal(expireAtBoundary(list, { ...current, phase: 'end' }).expired.length, 0)
  const nextStart = expireAtBoundary(list, { ...current, round: 2, phase: 'start' })
  assert.deepEqual(nextStart.expired.map(e => e.effect.id), ['prone'])
  const nextEnd = expireAtBoundary(nextStart.combatants, { ...current, round: 2, phase: 'end' })
  assert.deepEqual(nextEnd.expired.map(e => e.effect.id), ['stunned'])
})

test('next turn of a different creature can occur this round; reordering does not change identity', () => {
  const e = makeExpiration({ mode: 'end-other', targetId: 'm' }, 'p', current)
  const list = [third, enemy, { ...player, conditions: [{ id: 'grappled', expiration: e }] }]
  assert.equal(expireAtBoundary(list, { ...turnContext(third, 1), phase: 'end' }).expired.length, 0)
  assert.equal(expireAtBoundary(list, { ...turnContext(enemy, 1), phase: 'start' }).expired.length, 0)
  assert.equal(expireAtBoundary(list, { ...turnContext(enemy, 1), phase: 'end' }).expired.length, 1)
})

test('duration anchors to same point in initiative; one minute is ten rounds', () => {
  const expiration = makeExpiration({ mode: 'duration', duration: '1', unit: 'minutes' }, 'm', current)
  const list = [player, { ...enemy, conditions: [{ id: 'blinded', expiration }] }]
  assert.equal(expiration.round, 11)
  assert.equal(expireAtBoundary(list, { ...current, round: 10, phase: 'start' }).expired.length, 0)
  assert.equal(expireAtBoundary(list, { ...current, round: 11, phase: 'start' }).expired.length, 1)
  assert.equal(makeExpiration({ mode: 'manual' }, 'm', current), null)
  assert.equal(makeExpiration({ mode: 'duration', duration: 0 }, 'm', current), null)
})

test('current end expires; indefinite and custom effects persist until removed', () => {
  const list = [{ ...enemy, conditions: [{ id: 'prone', expiration: makeExpiration({ mode: 'current-end' }, 'm', current) }, { id: 'custom:curse', label: 'Curse', expiration: null }] }]
  const after = expireAtBoundary(list, { ...current, phase: 'end' })
  assert.deepEqual(after.expired.map(e => e.effect.id), ['prone'])
  assert.deepEqual(after.combatants[0].conditions.map(e => e.id), ['custom:curse'])
})

test('dead monsters are skipped but PCs still get turns; defeated anchors still expire', () => {
  const defeated = { ...enemy, damage: 20 }
  const next = forwardTurn([player, defeated, third], 0, 1)
  assert.equal(next.index, 2)
  assert.deepEqual(next.boundaries.map(b => [b.turnId, b.phase]), [['p', 'end'], ['m', 'start'], ['m', 'end'], ['other', 'start']])
  const wrap = forwardTurn([player, defeated], 0, 1)
  assert.equal(wrap.index, 0)
  assert.equal(wrap.round, 2)
  assert.equal(forwardTurn([defeated], 0, 1), null)
})

test('totals are per turn, per creature, and separate damage and healing', () => {
  const entry = (kind, amount, targetId, round = 1, turnId = 'p') => ({ kind, amount, targetId, targetName: targetId, round, turnId })
  const log = [entry('damage', 5, 'm', 2), entry('damage', 4, 'm', 1, 'other'), entry('healing', 3, 'm'), entry('damage', 7, 'm'), entry('damage', 4, 'other'), entry('damage', 10, 'm')]
  const groups = groupCombatLog(log)
  assert.equal(groups.length, 3)
  assert.deepEqual(groups[2].totals, [{ name: 'm', damage: 17, healing: 3 }, { name: 'other', damage: 4, healing: 0 }])
})

test('undo only works for latest compatible quick event on the same turn', () => {
  const result = applyHealth(enemy, 'damage', 7)
  const entry = { ...current, before: result.before, after: result.after, maxHp: 20, undoable: true }
  assert.equal(canUndoHealth(entry, result.combatant, current), true)
  assert.equal(canUndoHealth(entry, { ...result.combatant, damage: 10 }, current), false)
  assert.equal(canUndoHealth(entry, result.combatant, { ...current, round: 2 }), false)
  assert.equal(canUndoHealth({ ...entry, undoable: false }, result.combatant, current), false)
  assert.equal(canUndoHealth({ ...entry, before: null, after: null }, player, current), true)
})


test('inline health totals match the active turn, including undo and actual healing', () => {
  const event = (kind, amount, targetId, context = current) => ({ ...context, kind, amount, targetId })
  const damage = event('damage', 7, 'm')
  const log = [
    event('damage', 5, 'm', { ...current, round: 2 }),
    event('damage', 4, 'm', turnContext(third, 1)),
    event('healing', 3, 'm'), damage, event('damage', 10, 'm'),
    event('temp', 5, 'm'), event('correction', 0, 'm'),
    event('damage', 4, 'other'), event('healing', 0, 'p'),
  ]
  assert.deepEqual(currentTurnHealthTotals(log, current).get('m'), { damage: 17, healing: 3 })
  assert.deepEqual(currentTurnHealthTotals(log, current).get('other'), { damage: 4, healing: 0 })
  assert.deepEqual(currentTurnHealthTotals(log, current).get('p'), { damage: 0, healing: 0 })
  assert.deepEqual(currentTurnHealthTotals(log.filter(e => e !== damage), current).get('m'), { damage: 10, healing: 3 })
  assert.deepEqual(currentTurnHealthTotals(log, turnContext(third, 1)).get('m'), { damage: 4, healing: 0 })
  assert.equal(currentTurnHealthTotals(log, turnContext(third, 2)).size, 0)
})

test('defeated disclosure preserves initiative indices, active row and revival', () => {
  const defeated = { ...enemy, damage: enemy.maxHp }
  const list = [defeated, player, third]
  assert.deepEqual(combatantDisplayRows(list, 1, false).map(r => r.idx), [0, 1, 2])
  const grouped = combatantDisplayRows(list, 1, true)
  assert.deepEqual(grouped.map(r => r.idx), [1, 2, 0])
  assert.deepEqual(grouped.map(r => r.inDefeatedSection), [false, false, true])
  assert.deepEqual(combatantDisplayRows(list, 0, true).map(r => r.idx), [0, 1, 2])
  assert.equal(combatantDisplayRows(list, 0, true).some(r => r.inDefeatedSection), false)
  const revived = [applyHealth(defeated, 'healing', 1).combatant, player, third]
  assert.deepEqual(combatantDisplayRows(revived, 1, true).map(r => r.idx), [0, 1, 2])
  assert.deepEqual(list, [defeated, player, third])
})
