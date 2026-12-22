import test from 'node:test'
import assert from 'node:assert/strict'
import { initiativeQueue, expandCombatant } from '../src/utils/initiativeNavigation.js'
import { forwardTurn, expireAtBoundary, makeExpiration, turnContext } from '../src/utils/combatTracking.js'

const player = { id: 'p', type: 'player', name: 'PC', expanded: false }
const monster = { id: 'm', type: 'monster', name: 'Wolf', maxHp: 20, damage: 0, expanded: false }
const ally = { ...monster, id: 'a', isAlly: true, expanded: true }
const down = { ...monster, id: 'd', damage: 20 }
const ids = queue => queue.map(({ combatant }) => combatant.id)

test('queue is finite, active-first and wraps at the authoritative round boundary', () => {
  const list = [player, monster, ally]
  const queue = initiativeQueue(list, 1, 3)
  assert.deepEqual(ids(queue), ['m', 'a', 'p'])
  assert.deepEqual(queue.map(c => c.round), [3, 3, 4])
  assert.deepEqual(queue.map(c => c.active), [true, false, false])
  assert.deepEqual(list.map(c => c.id), ['p', 'm', 'a'])
  assert.equal(queue[0].combatant, monster)
})

test('defeated combatants are skipped without promoting the next card to active', () => {
  const queue = initiativeQueue([player, down, ally], 1, 4)
  assert.deepEqual(ids(queue), ['a', 'p'])
  assert.deepEqual(queue.map(c => c.active), [false, false])
  assert.deepEqual(queue.map(c => c.round), [4, 5])
  assert.deepEqual(initiativeQueue([down], 0, 1), [])
  assert.deepEqual(initiativeQueue([], 0, 1), [])
})

test('queue updates with healing, reordering, and reinforcement without duplicate cards', () => {
  const reinforcement = { ...monster, id: 'r', actsNextTurn: true }
  const revived = { ...down, damage: 8 }
  const list = [ally, player, reinforcement, revived]
  const queue = initiativeQueue(list, 1, 2)
  assert.deepEqual(ids(queue), ['p', 'r', 'd', 'a'])
  assert.equal(new Set(ids(queue)).size, queue.length)
  assert.equal(queue[1].combatant.actsNextTurn, true)
})

test('queue matches nextTurn skipping defeated and handles solo round wrap', () => {
  const list = [player, down, monster]
  const next = forwardTurn(list, 0, 2)
  assert.equal(initiativeQueue(list, 0, 2)[1].combatant, list[next.index])
  const wrap = forwardTurn(list, 2, 2)
  assert.equal(initiativeQueue(list, 2, 2)[1].round, wrap.round)
  assert.deepEqual(ids(initiativeQueue([monster], 0, 12)), ['m'])
  assert.equal(forwardTurn([monster], 0, 12).round, 13)
})

test('inspecting a creature expands only that creature without changing combat data or order', () => {
  const list = [player, { ...monster, conditions: [{ id: 'hidden' }], damage: 5 }, ally]
  const expanded = expandCombatant(list, 'm')
  assert.equal(expanded[0], list[0])
  assert.equal(expanded[2], list[2])
  assert.deepEqual(expanded[1], { ...list[1], expanded: true })
  assert.equal(expandCombatant(expanded, 'm')[1], expanded[1])
  assert.deepEqual(expandCombatant(list, 'invalid'), list)
})

test('Hidden and Invisible are independent and use existing expiration handling', () => {
  const context = turnContext(player, 1)
  const list = [{ ...monster, conditions: [
    { id: 'hidden', label: 'Hidden', expiration: makeExpiration({ mode: 'current-end' }, 'm', context) },
    { id: 'invisible', label: 'Invisible', expiration: makeExpiration({ mode: 'manual' }, 'm', context) },
  ] }]
  const result = expireAtBoundary(list, { ...context, phase: 'end' })
  assert.deepEqual(result.expired.map(e => e.effect.id), ['hidden'])
  assert.deepEqual(result.combatants[0].conditions.map(e => e.id), ['invisible'])
})
