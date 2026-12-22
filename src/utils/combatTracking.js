// Combat tracking is deliberately independent of the UI and monster templates.
export const isPlayer = c => c?.type === 'player'
export const isDefeated = c => !!c && !isPlayer(c) && (c.maxHp - c.damage <= 0)

export function playerDetails(player = {}) {
  return {
    name: player.name ?? '',
    playerName: player.playerName ?? '',
    ac: player.ac ?? '',
    passivePerception: player.passivePerception ?? '',
    notes: player.notes ?? '',
  }
}

export function updatePlayerSnapshots(encounters, player) {
  return encounters.map(enc => ({
    ...enc,
    entries: (enc.entries ?? []).map(e => e.type === 'player' && e.sourceId === player.id
      ? { ...e, name: player.name, player: { ...e.player, ...player } }
      : e),
  }))
}

export const wholePositive = value => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : 0

// A turn is identified by its creature and round, never by a mutable list index.
export function turnContext(combatant, round) {
  return { round, turnId: combatant?.id ?? null, turnName: combatant?.name ?? 'Combat' }
}

export function makeExpiration(config, affectedId, context) {
  const mode = config?.mode ?? 'manual'
  if (mode === 'manual') return null
  if (mode === 'duration') {
    const rounds = wholePositive(config.duration) * (config.unit === 'minutes' ? 10 : 1)
    if (!rounds || !Number.isSafeInteger(rounds) || !context.turnId) return null
    return { mode, targetId: context.turnId, phase: 'start', round: context.round + rounds }
  }
  if (mode === 'current-end') return { mode, targetId: context.turnId, phase: 'end', round: context.round }
  const targetId = mode.endsWith('-own') ? affectedId : config.targetId
  if (!targetId) return null
  return {
    mode, targetId, phase: mode.startsWith('start-') ? 'start' : 'end',
    // If the referenced creature is currently acting, its *next* turn is in a later round.
    round: context.round + (targetId === context.turnId ? 1 : 0),
  }
}

export function conditionLabel(condition) {
  const label = condition.label ?? condition.id.charAt(0).toUpperCase() + condition.id.slice(1)
  return condition.id === 'exhaustion' && condition.level ? label + ' ' + condition.level : label
}

export function expirationLabel(expiration, combatants, affectedId) {
  if (!expiration) return 'Until manually removed'
  const target = combatants.find(c => c.id === expiration.targetId)?.name ?? 'referenced creature'
  if (expiration.mode === 'duration') return 'Round ' + expiration.round + ' · start of ' + target + "'s turn"
  if (expiration.mode === 'current-end') return 'End of current turn'
  return (expiration.phase === 'start' ? 'Start' : 'End') + ' of ' +
    (expiration.targetId === affectedId ? 'own' : target + "'s") + ' next turn'
}

// Expiration is checked at each forward initiative boundary, including skipped
// defeated monsters. This prevents effects anchored to a defeated creature from
// remaining indefinitely. A previous-turn navigation is not a time rewind.
export function expireAtBoundary(combatants, boundary) {
  const expired = []
  const next = combatants.map(c => {
    const conditions = (c.conditions ?? []).filter(effect => {
      const e = effect.expiration
      if (!e || e.targetId !== boundary.turnId || e.phase !== boundary.phase || boundary.round < e.round) return true
      expired.push({ targetId: c.id, targetName: c.name, effect, context: boundary })
      return false
    })
    return conditions.length === (c.conditions ?? []).length ? c : { ...c, conditions }
  })
  return { combatants: next, expired }
}

export function forwardTurn(combatants, index, round) {
  if (!combatants.length || combatants.every(isDefeated)) return null
  const boundaries = [{ ...turnContext(combatants[index], round), phase: 'end' }]
  let nextIndex = index
  let nextRound = round
  do {
    nextIndex++
    if (nextIndex >= combatants.length) { nextIndex = 0; nextRound++ }
    const context = turnContext(combatants[nextIndex], nextRound)
    boundaries.push({ ...context, phase: 'start' })
    if (!isDefeated(combatants[nextIndex])) break
    boundaries.push({ ...context, phase: 'end' })
  } while (true)
  return { index: nextIndex, round: nextRound, boundaries }
}

// Reported damage includes overkill/temporary HP; healing totals count HP actually
// restored for DM-managed creatures. PCs only receive log events, never HP state.
export function applyHealth(c, kind, raw) {
  const requested = wholePositive(raw)
  if (!requested || !['damage', 'healing', 'temp'].includes(kind)) return null
  if (isPlayer(c)) return { combatant: c, amount: requested, requested, before: null, after: null }
  const maxHp = Math.max(0, Number(c.maxHp) || 0)
  const before = { damage: Math.min(maxHp, Math.max(0, c.damage ?? 0)), tempHp: Math.max(0, c.tempHp ?? 0) }
  let after = { ...before }
  let amount = requested
  if (kind === 'damage') {
    const absorbed = Math.min(before.tempHp, requested)
    after.tempHp -= absorbed
    after.damage = Math.min(maxHp, before.damage + requested - absorbed)
  } else if (kind === 'healing') {
    after.damage = Math.max(0, before.damage - requested)
    amount = before.damage - after.damage
  } else {
    after.tempHp = Math.max(before.tempHp, requested)
    amount = after.tempHp - before.tempHp
  }
  return { combatant: { ...c, ...after }, amount, requested, before, after }
}

export function canUndoHealth(entry, target, context) {
  if (!entry?.undoable || !target || entry.round !== context.round || entry.turnId !== context.turnId) return false
  if (isPlayer(target)) return entry.before === null
  return !!entry.after && target.damage === entry.after.damage &&
    (target.tempHp ?? 0) === entry.after.tempHp && target.maxHp === entry.maxHp
}

// The log stays chronological (newest first), with one group per distinct
// initiative turn. Totals are calculated from events, not monster HP snapshots.
export function groupCombatLog(log) {
  const groups = new Map()
  for (const event of log) {
    const key = event.round + ':' + (event.turnId ?? 'combat')
    if (!groups.has(key)) groups.set(key, { key, round: event.round, turnName: event.turnName ?? 'Combat', events: [], totals: new Map() })
    const group = groups.get(key)
    group.events.push(event)
    if (event.kind === 'damage' || event.kind === 'healing') {
      if (!group.totals.has(event.targetId)) group.totals.set(event.targetId, { name: event.targetName, damage: 0, healing: 0 })
      group.totals.get(event.targetId)[event.kind] += event.amount
    }
  }
  return [...groups.values()].map(g => ({ ...g, totals: [...g.totals.values()] }))
}

// Inline totals use the same event amounts as the combat log, not HP snapshots.
// Inspecting a different row does not change the active turn's context.
export function currentTurnHealthTotals(log, context) {
  const totals = new Map()
  for (const event of log) {
    if (event.round !== context.round || event.turnId !== context.turnId ||
        !['damage', 'healing'].includes(event.kind)) continue
    if (!totals.has(event.targetId)) totals.set(event.targetId, { damage: 0, healing: 0 })
    totals.get(event.targetId)[event.kind] += event.amount
  }
  return totals
}

// Group for display without changing initiative or the original drag indices.
// Keep the active creature in view even if it reaches 0 HP during its turn.
export function combatantDisplayRows(combatants, activeIndex, hideDefeated) {
  const rows = combatants.map((c, idx) => ({
    c, idx, inDefeatedSection: hideDefeated && idx !== activeIndex && isDefeated(c),
  }))
  return hideDefeated ? [
    ...rows.filter(row => !row.inDefeatedSection),
    ...rows.filter(row => row.inDefeatedSection),
  ] : rows
}
