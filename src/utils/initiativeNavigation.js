import { isDefeated } from './combatTracking.js'

// A presentation-only rotation of the authoritative initiative list. Never
// reorder or duplicate combatants in state; skipped monsters stay in the list.
export function initiativeQueue(combatants, turnIdx, round) {
  if (turnIdx < 0 || turnIdx >= combatants.length) return []
  const queue = []
  for (let offset = 0; offset < combatants.length; offset++) {
    const position = turnIdx + offset
    const index = position % combatants.length
    const combatant = combatants[index]
    if (!isDefeated(combatant)) {
      queue.push({ combatant, round: round + Number(position >= combatants.length), active: offset === 0 })
    }
  }
  return queue
}

// Inspecting or advancing to a creature opens only its block. Leave the
// rest of the DM's manually expanded/collapsed blocks untouched.
export function expandCombatant(combatants, id) {
  return combatants.map(c => c.id === id && !c.expanded ? { ...c, expanded: true } : c)
}
