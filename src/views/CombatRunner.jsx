import { useState, useRef, useEffect, useLayoutEffect, Fragment } from 'react';
import { initiativeQueue, expandCombatant } from '../utils/initiativeNavigation';
import { isPlayer, isDefeated, playerDetails, wholePositive, turnContext, makeExpiration, expirationLabel, conditionLabel, expireAtBoundary, forwardTurn, applyHealth, canUndoHealth, groupCombatLog, currentTurnHealthTotals, combatantDisplayRows } from '../utils/combatTracking';
import Modal from '../components/Modal';
import MonsterForm from '../components/MonsterForm';
import SpellcastingBlock from '../components/SpellcastingBlock';
import AttacksBlock from '../components/AttacksBlock';
import RechargeBlock from '../components/RechargeBlock';
import MonsterTraitsBlock from '../components/MonsterTraitsBlock';
import AbilityGrid from '../components/AbilityGrid';
import FormattedText from '../components/FormattedText';
import BulletTextarea from '../components/BulletTextarea';
import StrategyView, { CollapsibleSection, TriggerChips } from '../components/StrategyBlock';
import {
  normalizeMonster, isLimitedSpell, spellFrequencyLabel, spellDefenseLine, SPELL_ACTION_TYPES,
  normalizeAttack, attackDamageParts, attackDamageText, attackKindLabel, attackReachText,
  multiattackText, multiattackSpellOptions, numberWord, diceAverage, rollDiceExpr,
  applyDamageDefenses, damageResponse, DAMAGE_RESPONSE_LABELS, damageTypeFromText,
  damageTypeLabel, hasDefenses, hasOtherSpeeds, speedText,
  hasStrategy, strategyTriggers,
  normalizeRechargeAbility, rechargeLabel, rechargeShortLabel, rechargeDefenseLine,
  rechargeDamageParts, rechargeDamageText, rechargeSucceeds, rollD6,
} from '../utils/helpers';

// ─── Constants ────────────────────────────────────────────────────────────────

const CONDITIONS = [
  { id: 'blinded',       label: 'Blinded',       color: '#6b7280', bg: '#f3f4f6' },
  { id: 'charmed',       label: 'Charmed',       color: '#db2777', bg: '#fce7f3' },
  { id: 'deafened',      label: 'Deafened',      color: '#7c3aed', bg: '#ede9fe' },
  { id: 'exhaustion',    label: 'Exhaustion',    color: '#ea580c', bg: '#ffedd5' },
  { id: 'frightened',    label: 'Frightened',    color: '#ca8a04', bg: '#fef9c3' },
  { id: 'grappled',      label: 'Grappled',      color: '#0d9488', bg: '#ccfbf1' },
  { id: 'incapacitated', label: 'Incapacitated', color: '#dc2626', bg: '#fee2e2' },
  { id: 'invisible',     label: 'Invisible',     color: '#4d7c0f', bg: '#ecfccb' },
  { id: 'paralyzed',     label: 'Paralyzed',     color: '#e11d48', bg: '#ffe4e6' },
  { id: 'petrified',     label: 'Petrified',     color: '#78716c', bg: '#f5f5f4' },
  { id: 'poisoned',      label: 'Poisoned',      color: '#65a30d', bg: '#ecfccb' },
  { id: 'prone',         label: 'Prone',         color: '#b45309', bg: '#fef3c7' },
  { id: 'restrained',    label: 'Restrained',    color: '#0369a1', bg: '#e0f2fe' },
  { id: 'stunned',       label: 'Stunned',       color: '#6d28d9', bg: '#ede9fe' },
  { id: 'unconscious',   label: 'Unconscious',   color: '#1e293b', bg: '#e2e8f0' },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function rollD20() { return Math.floor(Math.random() * 20) + 1; }

function rollDice(expr) {
  const m = expr?.match(/(\d+)d(\d+)([+-]\d+)?/i);
  if (!m) return parseInt(expr) || 0;
  let total = 0;
  for (let i = 0; i < parseInt(m[1]); i++)
    total += Math.floor(Math.random() * parseInt(m[2])) + 1;
  if (m[3]) total += parseInt(m[3]);
  return Math.max(1, total);
}

function hpStatus(currentHp, maxHp) {
  const pct = maxHp > 0 ? currentHp / maxHp : 0;
  if (pct <= 0)   return 'dead';
  if (pct < 0.10) return 'critical';
  if (pct < 0.50) return 'bloody';
  return 'healthy';
}

function hpStatusClass(status) {
  if (status === 'healthy')  return 'hp-healthy';
  if (status === 'bloody')   return 'hp-bloody';
  if (status === 'critical') return 'hp-critical';
  return '';
}

function hpBarColor(status) {
  if (status === 'healthy') return 'var(--green)';
  if (status === 'bloody')  return 'var(--orange)';
  return 'var(--accent)';
}

function dexMod(abilities) {
  return abilities ? Math.floor((abilities.dex - 10) / 2) : 0;
}

function clampInit(val) {
  const n = parseInt(val);
  if (isNaN(n)) return '';
  return String(Math.max(1, n));
}

// ── Sides ────────────────────────────────────────────────────────────────────
// Every combatant belongs to one of three sides. Allies are monsters flagged
// `isAlly` in the library; they fight for the party but roll as their own group.

const SIDES = [
  { id: 'player', label: 'Players' },
  { id: 'ally',   label: 'Allies'  },
  { id: 'enemy',  label: 'Enemies' },
];

const SIDE_RANK = { player: 0, ally: 1, enemy: 2 };

function sideOf(c) {
  if (c.type === 'player') return 'player';
  return c.isAlly ? 'ally' : 'enemy';
}

// Inline override so allies get a green dot without needing a new CSS class.
function sideDotStyle(c) {
  return sideOf(c) === 'ally' ? { background: 'var(--green)' } : {};
}

// A single initiative roll: the raw d20 face plus a modifier. The total is
// floored at 1 (the input fields don't accept lower); `die` is kept so the
// initiative screen can show what actually came up on the d20.
function rollInit(mod) {
  const die = rollD20();
  const m = mod ?? 0;
  return { die, mod: m, total: Math.max(1, die + m) };
}

// One roll shared by a whole group: a single d20 plus the group's best modifier,
// so every member ends up with the same number and acts together.
function rollGroupInit(members) {
  if (members.length === 0) return null;
  const bestMod = Math.max(...members.map(c => c.initMod ?? 0));
  return rollInit(bestMod);
}

function fmtMod(mod) {
  return mod >= 0 ? `+${mod}` : String(mod);
}

// ── Recharge abilities ───────────────────────────────────────────────────────
// Per-combatant state:
//   rechargeSpent   { [abilityId]: true } — used and waiting to recharge
//   rechargePending [abilityId]          — spent at the start of this turn, still to roll
//   rechargeRolls   { [abilityId]: { roll, success } } — this turn's results

function rechargeAbilitiesOf(c) {
  if (!c || c.type !== 'monster') return [];
  return (c.template?.rechargeAbilities ?? []).map(normalizeRechargeAbility);
}

// Start of a monster's turn: everything still spent needs a roll.
function startTurnRecharge(c) {
  const pending = rechargeAbilitiesOf(c).filter(a => c.rechargeSpent?.[a.id]).map(a => a.id);
  if (pending.length === 0 && !c.rechargePending?.length && !Object.keys(c.rechargeRolls ?? {}).length) return c;
  return { ...c, rechargePending: pending, rechargeRolls: {} };
}

// Turn over: drop any leftover reminder and results.
function endTurnRecharge(c) {
  if (!c.rechargePending?.length && !Object.keys(c.rechargeRolls ?? {}).length) return c;
  return { ...c, rechargePending: [], rechargeRolls: {} };
}

// Keep recharge state only for abilities the (possibly edited) template still has.
function clampRechargeState(c, abilities) {
  const ids = new Set((abilities ?? []).map(a => a.id));
  const spent = {};
  for (const id of Object.keys(c.rechargeSpent ?? {})) if (ids.has(id)) spent[id] = true;
  const rolls = {};
  for (const [id, r] of Object.entries(c.rechargeRolls ?? {})) if (ids.has(id)) rolls[id] = r;
  return {
    rechargeSpent: spent,
    rechargePending: (c.rechargePending ?? []).filter(id => ids.has(id) && spent[id]),
    rechargeRolls: rolls,
  };
}

export function buildCombatants(entries, roster = []) {
  const result = [];
  for (const entry of entries) {
    if (entry.type === 'player') {
      const p = playerDetails(roster.find(player => player.id === entry.sourceId) ?? entry.player ?? { name: entry.name });
      result.push({
        id: `${entry.id}-0`,
        sourceId: entry.sourceId,
        type: 'player',
        ...p,
        initiative: null,
        conditions: [],
        expanded: false,
      });
    } else if (entry.type === 'monster') {
      const m = normalizeMonster(entry.monster);
      const count = entry.count || 1;
      const groupInitMod = dexMod(m.abilities) + (m.initiativeMod ?? 0);
      for (let i = 0; i < count; i++) {
        const maxHp = m.hp ?? 10;
        result.push({
          id: `${entry.id}-${i}`,
          sourceId: entry.sourceId,
          groupKey: entry.sourceId,
          type: 'monster',
          isAlly: !!m.isAlly,
          name: count > 1 ? `${m.name} ${i + 1}` : m.name,
          baseName: m.name,
          maxHp,
          damage: 0,
          tempHp: 0,
          ac: m.ac ?? 10,
          speed: m.speed ?? 30,
          initiative: null,
          initMod: groupInitMod,
          conditions: [],
          spellSlots: null,        // monsters don't use slots
          usedSlots: {},
          spellcasting: m.spellcasting ?? null,
          usedSpells: {},          // { [spellId]: uses spent } for X/Day spells
          rechargeSpent: {},       // { [abilityId]: true } for used recharge abilities
          rechargePending: [],
          rechargeRolls: {},
          attacks: m.attacks ?? [],
          spells: m.spells ?? [],
          notes: m.notes ?? '',
          strategy: m.strategy ?? null,
          // Per-creature plan from the encounter builder (adds to the library strategy)
          instanceStrategy: entry.instanceStrategies?.[i] ?? '',
          abilities: m.abilities ?? null,
          expanded: false,
          cr: m.cr,
          diverged: false,
          template: JSON.parse(JSON.stringify(m)),
        });
      }
    }
  }
  return result;
}

// ─── Library sync helpers ─────────────────────────────────────────────────────

// Recompute a monster's initiative modifier from its template.
function monsterInitMod(m) {
  return dexMod(m?.abilities) + (m?.initiativeMod ?? 0);
}

// Clamp spent X/Day uses to the (possibly new) per-day limits. Uses for
// spells that were removed, or are now At Will, are dropped.
function clampUsedSpells(usedSpells, spells) {
  const next = {};
  for (const sp of spells ?? []) {
    const used = usedSpells?.[sp.id] ?? 0;
    if (isLimitedSpell(sp) && used > 0) next[sp.id] = Math.min(used, sp.usesPerDay);
  }
  return next;
}

// Pull a dice expression like "8d6" or "2d10+4" out of free text.
function diceFromText(text) {
  const m = (text ?? '').match(/\d*d\d+(\s*[+-]\s*\d+)?/i);
  return m ? m[0].replace(/\s+/g, '') : '';
}

// Re-number an instance name when its base (library) name changes,
// preserving any " 2"/" 3" suffix the instance already had.
function renameFromBase(currentName, oldBase, newBase) {
  if (oldBase && currentName.startsWith(oldBase)) {
    return newBase + currentName.slice(oldBase.length);
  }
  return newBase;
}

// Field-merge a library template onto a live combatant.
// Template-level stats are overwritten; transient combat state is preserved:
// damage, tempHp, conditions, initiative, expanded, and (clamped) spell and
// recharge ability uses.
function applyTemplateToCombatant(c, rawTmpl) {
  const tmpl = normalizeMonster(rawTmpl);
  const spells = tmpl.spells ?? [];
  const maxHp = tmpl.hp ?? c.maxHp;
  return {
    ...c,
    isAlly: !!tmpl.isAlly,
    name: renameFromBase(c.name, c.baseName, tmpl.name),
    baseName: tmpl.name,
    maxHp,
    damage: Math.min(c.damage ?? 0, maxHp), // keep damage taken, but never exceed new max
    ac: tmpl.ac ?? 10,
    speed: tmpl.speed ?? 30,
    initMod: monsterInitMod(tmpl),
    spellSlots: null,
    usedSlots: {},
    spellcasting: tmpl.spellcasting ?? null,
    usedSpells: clampUsedSpells(c.usedSpells, spells),
    ...clampRechargeState(c, tmpl.rechargeAbilities),
    attacks: tmpl.attacks ?? [],
    spells,
    notes: tmpl.notes ?? '',
    strategy: tmpl.strategy ?? null,   // library strategy updates; instanceStrategy is kept via ...c
    abilities: tmpl.abilities ?? null,
    cr: tmpl.cr,
    template: JSON.parse(JSON.stringify(tmpl)),
    diverged: false,
  };
}

// Build a monster-shaped object (for the edit form) from a live combatant,
// using its stored template as the base for fields not tracked per-instance.
function combatantToMonster(c) {
  const base = c.template ?? {};
  return {
    ...base,
    id: c.sourceId,
    name: c.baseName ?? c.name,
    hp: c.maxHp,
    maxHp: c.maxHp,
    ac: c.ac,
    speed: c.speed,
    initiativeMod: base.initiativeMod ?? 0,
    abilities: c.abilities ?? base.abilities ?? null,
    attacks: c.attacks ?? [],
    spells: c.spells ?? [],
    spellcasting: c.spellcasting ?? base.spellcasting ?? null,
    notes: c.notes ?? '',
    strategy: c.strategy ?? base.strategy ?? null,
    cr: c.cr ?? base.cr,
  };
}

// ─── Sub-components ───────────────────────────────────────────────────────────

// condition is now { id, turns } — turns === null means indefinite
const EXTRA_EFFECTS = [
  { id: 'hidden', label: 'Hidden', color: '#475569', bg: '#e2e8f0' },
  { id: 'concentrating', label: 'Concentrating', color: '#2563eb', bg: '#dbeafe' },
  { id: 'surprised', label: 'Surprised', color: '#b45309', bg: '#fef3c7' },
  { id: 'downed', label: 'Downed', color: '#b91c1c', bg: '#fee2e2' },
];
const EFFECT_DEFS = [...CONDITIONS, ...EXTRA_EFFECTS];

function ConditionChip({ condition, combatants, affectedId, onRemove }) {
  const def = EFFECT_DEFS.find(c => c.id === condition.id) ?? { label: condition.label ?? condition.id, color: '#5b21b6', bg: '#ede9fe' };
  const detail = expirationLabel(condition.expiration, combatants, affectedId);
  const title = [conditionLabel(condition), detail, condition.notes].filter(Boolean).join(' · ');
  return (
    <span className="condition-chip" style={{ background: def.bg, color: def.color }} title={title}>
      {conditionLabel(condition)}
      {condition.expiration && <span style={{ opacity: 0.8 }}> ⏱</span>}
      {onRemove && <button className="effect-remove" type="button" title={`Remove ${conditionLabel(condition)}`} aria-label={`Remove ${conditionLabel(condition)}`} onClick={e => { e.stopPropagation(); onRemove(condition.id); }}>×</button>}
    </span>
  );
}

// The strip is a view of combatants, not a second initiative tracker. A card
// only navigates to its row; Next/Prev are the sole turn-advancement controls.
function InitiativeCarousel({ combatants, turnIdx, round, selectedId, onInspect }) {
  const queue = initiativeQueue(combatants, turnIdx, round);
  const activeId = combatants[turnIdx]?.id;
  const trackRef = useRef(null);
  const previousRef = useRef(null);
  const [overflow, setOverflow] = useState({ left: false, right: false });
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function measureOverflow() {
    const track = trackRef.current;
    if (!track) return;
    const left = track.scrollLeft > 2;
    const right = track.scrollLeft + track.clientWidth < track.scrollWidth - 2;
    setOverflow(old => old.left === left && old.right === right ? old : { left, right });
  }

  // Reset to the active card on a real turn change, never while inspecting.
  // Animate the finite, keyed cards from their previous positions rather than
  // creating duplicate copies of combatants or changing their initiative.
  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const cards = Array.from(track.querySelectorAll('[data-initiative-id]'));
    const prior = previousRef.current;
    const turnChanged = prior && (prior.activeId !== activeId || prior.round !== round);
    const positions = new Map(cards.map(card => [card.dataset.initiativeId, card.offsetLeft]));
    if (turnChanged) {
      const wasAtStart = track.scrollLeft < 3;
      track.scrollLeft = 0;
      for (const card of cards) {
        card.getAnimations?.().forEach(animation => animation.cancel());
        if (!wasAtStart || reducedMotion() || !card.animate) continue;
        const old = prior.positions.get(card.dataset.initiativeId);
        if (old === undefined) continue;
        const delta = old - positions.get(card.dataset.initiativeId);
        if (!delta) continue;
        // The completed turn wraps to the far end instead of flying across
        // every remaining card in the queue.
        const wrapped = card.dataset.initiativeId === prior.activeId && delta < 0;
        const steps = wrapped || Math.abs(delta) > card.offsetWidth * 2
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [{ transform: 'translateX(' + delta + 'px)' }, { transform: 'translateX(0)' }];
        card.animate(steps, { duration: 220, easing: 'ease-out' });
      }
    }
    previousRef.current = { activeId, round, positions };
    measureOverflow();
  });

  useEffect(() => {
    const track = trackRef.current;
    if (!track || !window.ResizeObserver) return;
    const observer = new ResizeObserver(measureOverflow);
    observer.observe(track);
    return () => observer.disconnect();
  }, []);

  function scrollCards(direction) {
    const track = trackRef.current;
    if (!track) return;
    track.scrollBy({ left: direction * Math.max(165, track.clientWidth * 0.7),
      behavior: reducedMotion() ? 'auto' : 'smooth' });
  }

  return (
    <div className="initiative-carousel">
      <button type="button" className="btn btn-ghost initiative-scroll" aria-label="Scroll initiative left"
        title="View earlier cards" disabled={!overflow.left} onClick={() => scrollCards(-1)}>‹</button>
      <div ref={trackRef} className="initiative-track" onScroll={measureOverflow} role="group" aria-label="Upcoming initiative order">
        {queue.length === 0 && <div className="initiative-empty">No active combatants. Heal a defeated monster to return it to initiative.</div>}
        {queue.map(({ combatant: c, round: cardRound, active }, i) => {
          const player = isPlayer(c);
          const hp = player ? null : c.maxHp - c.damage;
          const hpPct = c.maxHp > 0 ? Math.max(0, Math.min(100, hp / c.maxHp * 100)) : 0;
          const triggers = player ? {} : strategyTriggers(c.strategy, hp, c.maxHp);
          const effects = c.conditions ?? [];
          const hints = [
            c.rechargePending?.length > 0 ? 'Roll to recharge' : null,
            triggers.retreat ? 'Retreat' : null,
            triggers.wounded ? 'Wounded' : null,
            c.actsNextTurn ? 'New combatant' : null,
          ].filter(Boolean);
          const status = active ? 'Active turn' : (i === 1 && queue[0].active || i === 0) ? 'Up next' : c.isAlly ? 'Ally' : player ? 'Player' : 'Monster';
          const stats = [!player && hp + '/' + c.maxHp + ' HP', 'AC ' + (c.ac === '' ? '—' : c.ac ?? '—'),
            player && 'PP ' + (c.passivePerception === '' ? '—' : c.passivePerception ?? '—')].filter(Boolean).join(' · ');
          const detail = [status, c.name, 'Initiative ' + (c.initiative ?? '—'), stats, ...effects.map(conditionLabel), ...hints].join(' · ');
          const startsRound = cardRound > (i === 0 ? round : queue[i - 1].round);
          return <Fragment key={c.id}>
            {startsRound && <div className="initiative-round-divider" title={'Round ' + cardRound + ' begins'}>R{cardRound}</div>}
            <button type="button" data-initiative-id={c.id}
              className={['initiative-card', active && 'is-active', selectedId === c.id && !active && 'is-selected'].filter(Boolean).join(' ')}
              aria-current={active ? 'step' : undefined}
              aria-label={'Inspect ' + detail} title={detail}
              onClick={() => onInspect(c.id)}>
              <span className="initiative-card-top">
                <span className={'combatant-dot ' + (player ? 'dot-player' : 'dot-monster')} style={sideDotStyle(c)} />
                <span className="initiative-card-status">{status}</span>
                <span className="initiative-card-init" title="Initiative">{c.initiative ?? '—'}</span>
              </span>
              <span className="initiative-card-name">{c.name}</span>
              <span className="initiative-card-stats">{stats}</span>
              <span className="initiative-hp-space">
                {!player && <span className="hp-bar-track"><span className="hp-bar-fill" style={{ width: hpPct + '%', background: hpBarColor(hpStatus(hp, c.maxHp)) }} /></span>}
              </span>
              <span className="initiative-effect-list">
                {effects.slice(0, 2).map(effect => <ConditionChip key={effect.id} condition={effect} combatants={combatants} affectedId={c.id} />)}
                {effects.length > 2 && <span className="initiative-effect-more">+{effects.length - 2}</span>}
                {hints.length > 0 && <span className="initiative-alert" title={hints.join(' · ')}>⚠ {hints[0]}{hints.length > 1 ? ' +' + (hints.length - 1) : ''}</span>}
              </span>
            </button>
          </Fragment>;
        })}
        {queue.length > 0 && queue[queue.length - 1].round === round &&
          <div className="initiative-round-divider" title={'Round ' + (round + 1) + ' begins'}>R{round + 1}</div>}
      </div>
      <button type="button" className="btn btn-ghost initiative-scroll" aria-label="Scroll initiative right"
        title="View upcoming cards" disabled={!overflow.right} onClick={() => scrollCards(1)}>›</button>
    </div>
  );
}

const DEFAULT_EXPIRATION = { mode: 'manual', duration: '1', unit: 'rounds', targetId: '' };
function validExpiration(config, combatants, affectedId) {
  return (config.mode !== 'duration' || !!wholePositive(config.duration)) &&
    (!config.mode.endsWith('-other') || combatants.some(x => x.id === config.targetId && x.id !== affectedId));
}

function ExpiryFields({ config, combatants, affectedId, onChange }) {
  const { mode, duration, unit, targetId } = config;
  const other = mode.endsWith('-other');
  return <>
      <label className="field-label">Next effect expires</label>
      <select aria-label="Next effect expires" value={mode} onChange={e => onChange({ mode: e.target.value })} style={{ marginBottom: 6 }}>
        <option value="manual">Manually removed</option>
        <option value="duration">After a duration</option>
        <option value="current-end">End of current turn</option>
        <option value="start-own">Start of affected creature’s next turn</option>
        <option value="end-own">End of affected creature’s next turn</option>
        <option value="start-other">Start of another creature’s next turn</option>
        <option value="end-other">End of another creature’s next turn</option>
      </select>
      {mode === 'duration' && <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
        <input aria-label="Effect duration" type="number" min={1} value={duration} onChange={e => onChange({ duration: e.target.value })} style={{ width: 70 }} />
        <select aria-label="Duration unit" value={unit} onChange={e => onChange({ unit: e.target.value })}><option value="rounds">Rounds</option><option value="minutes">In-game minutes</option></select>
      </div>}
      {other && <select aria-label="Expiration creature" value={targetId} onChange={e => onChange({ targetId: e.target.value })} style={{ marginBottom: 6 }}>
        <option value="">Select creature…</option>
        {combatants.filter(x => x.id !== affectedId).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>}
  </>;
}

function ConditionToggleGrid({ c, combatants, onToggle }) {
  const [selected, setSelected] = useState(null);
  const [config, setConfig] = useState(DEFAULT_EXPIRATION);
  const [keepExpiration, setKeepExpiration] = useState(false);
  const [level, setLevel] = useState('1');
  const [notes, setNotes] = useState('');
  const [custom, setCustom] = useState('');
  const active = c.conditions ?? [];
  const selectedId = selected?.id === 'custom' ? `custom:${custom.trim().toLowerCase()}` : selected?.id;
  const existing = active.find(e => e.id === selectedId);
  const valid = !!selected && (selected.id !== 'custom' || (!!custom.trim() && !existing))
    && (keepExpiration || validExpiration(config, combatants, c.id));

  function select(def) {
    const entry = active.find(e => e.id === def.id);
    setSelected(def);
    setConfig(DEFAULT_EXPIRATION);
    setKeepExpiration(!!entry?.expiration);
    setLevel(String(entry?.level ?? 1));
    setNotes(entry?.notes ?? '');
    setCustom('');
  }

  function apply() {
    if (!valid) return;
    onToggle(c.id, selectedId, {
      ...config, label: selected.id === 'custom' ? custom.trim() : selected.label,
      notes: notes.trim(), keepExpiration,
      level: selectedId === 'exhaustion' ? Number(level) : undefined,
    });
    setSelected(null);
  }

  function remove(id) {
    onToggle(c.id, id, null);
    if (selectedId === id) setSelected(null);
  }

  function renderPill(def) {
    const entry = active.find(e => e.id === def.id);
    return (
      <button key={def.id} type="button" className={`condition-toggle${entry ? ' active' : ''}${selected?.id === def.id ? ' selected' : ''}`}
        style={entry ? { background: def.color, borderColor: def.color } : {}}
        aria-pressed={selected?.id === def.id} onClick={() => select(def)}
        title={entry ? 'Active — select to edit' : undefined}>
        {def.label}{entry?.level ? ` ${entry.level}` : ''}{entry?.expiration ? ' ⏱' : ''}
      </button>
    );
  }

  return (
    <div className="condition-editor">
      {active.length > 0 && <div className="condition-editor-active">
        <div className="field-label">Active effects</div>
        {active.map(effect => <div key={effect.id} className="condition-editor-active-row">
          <ConditionChip condition={effect} combatants={combatants} affectedId={c.id} onRemove={remove} />
          <span className="condition-editor-effect-detail">{expirationLabel(effect.expiration, combatants, c.id)}{effect.notes ? ` · ${effect.notes}` : ''}</span>
          {effect.id.startsWith('custom:') && <button type="button" className="btn btn-ghost btn-sm" onClick={() => select({ id: effect.id, label: effect.label ?? conditionLabel(effect) })}>Edit</button>}
        </div>)}
      </div>}

      <div className="field-label">Select a condition</div>
      <div className="condition-toggle-grid">{CONDITIONS.map(renderPill)}</div>
      <div className="field-label" style={{ marginTop: 10 }}>Other effects</div>
      <div className="condition-toggle-grid">
        {EXTRA_EFFECTS.map(renderPill)}
        <button type="button" className={`condition-toggle${selected?.id === 'custom' ? ' selected' : ''}`}
          aria-pressed={selected?.id === 'custom'} onClick={() => select({ id: 'custom', label: 'Custom effect' })}>+ Custom effect</button>
      </div>

      {selected && <div className="condition-editor-options">
        <div className="condition-editor-selection">{existing ? 'Edit' : 'Add'} {selected.label}</div>
        {selected.id === 'custom' && <input type="text" aria-label="Custom effect name" value={custom} placeholder="Effect name" onChange={e => setCustom(e.target.value)} />}
        {selectedId === 'exhaustion' && <div className="condition-editor-level">
          <label htmlFor="condition-exhaustion-level" className="field-label" style={{ margin: 0 }}>Exhaustion level</label>
          <select id="condition-exhaustion-level" value={level} onChange={e => setLevel(e.target.value)} style={{ width: 64 }}>
            {[1,2,3,4,5,6].map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>}
        {existing?.expiration && <label className="condition-editor-keep">
          <input type="checkbox" checked={keepExpiration} onChange={e => setKeepExpiration(e.target.checked)} /> Keep existing expiration
        </label>}
        {!keepExpiration && <ExpiryFields config={config} combatants={combatants} affectedId={c.id} onChange={change => setConfig(prev => ({ ...prev, ...change }))} />}
        <details key={selected.id}>
          <summary>{notes ? 'Effect notes' : '+ Effect notes (optional)'}</summary>
          <input type="text" aria-label="Effect notes" placeholder="Effect notes (optional)" value={notes} onChange={e => setNotes(e.target.value)} />
        </details>
        <div className="condition-editor-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(null)}>Cancel</button>
          <button type="button" className="btn btn-accent btn-sm" disabled={!valid} onClick={apply}>{existing ? 'Update effect' : 'Apply effect'}</button>
        </div>
      </div>}
    </div>
  );
}

function SlotPips({ total, used, onToggle }) {
  return (
    <div className="slot-pips">
      {Array.from({ length: total }).map((_, i) => (
        <div key={i} className={`slot-pip${i < used ? ' used' : ''}`}
          onClick={() => onToggle(i)} title={i < used ? 'Expended' : 'Available'} />
      ))}
    </div>
  );
}

function QuickHP({ c, onHealth, onOpenConditions, totals }) {
  const [val, setVal] = useState('');
  function record(kind) {
    const amount = wholePositive(val);
    if (!amount) return;
    onHealth(c.id, kind, amount);
    setVal('');
  }
  return (
    <div className="quick-health">
      <input aria-label={`Damage or healing amount for ${c.name}`} type="number" min={1} placeholder="Amount" value={val}
        onChange={e => setVal(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); record('damage'); } }} />
      <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--accent)' }} disabled={!wholePositive(val)} onClick={() => record('damage')}>Damage</button>
      <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--green)' }} disabled={!wholePositive(val)} onClick={() => record('healing')}>Heal</button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenConditions}>+ Condition</button>
      {totals && <span className="quick-health-totals" aria-live="polite">
        This turn: {totals.damage > 0 && <span style={{ color: 'var(--accent)' }}>{totals.damage} damage</span>}
        {totals.damage > 0 && totals.healing > 0 ? ' · ' : ''}
        {totals.healing > 0 && <span style={{ color: 'var(--green-text)' }}>{totals.healing} healed</span>}
        {!totals.damage && !totals.healing && '0 HP restored'}
      </span>}
    </div>
  );
}

// ─── Expandable attack/spell row with notes ───────────────────────────────────

function AttackRowExpand({ atk, isLast }) {
  const [open, setOpen] = useState(false);
  const hasNotes = atk.notes && atk.notes.trim().length > 0;
  return (
    <div style={{ borderBottom: !isLast ? '1px solid var(--border)' : 'none' }}>
      <div className="attack-row" style={{ cursor: hasNotes ? 'pointer' : 'default' }}
        onClick={() => hasNotes && setOpen(o => !o)}>
        <span className="attack-name">{atk.name}</span>
        {atk.hitBonus !== undefined && <span className="attack-stat">{atk.hitBonus >= 0 ? '+' : ''}{atk.hitBonus} to hit</span>}
        {atk.damage && <span className="attack-stat">{atk.damage} {atk.damageType ?? ''}</span>}
        {hasNotes && (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
            style={{ marginLeft: 'auto', color: 'var(--text3)', flexShrink: 0, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }}>
            <polyline points="6 9 12 15 18 9" />
          </svg>
        )}
      </div>
      {open && hasNotes && (
        <div style={{ padding: '6px 12px 8px', fontSize: 11, color: 'var(--text2)', lineHeight: 1.5, background: 'var(--surface2)', borderTop: '1px solid var(--border)' }}>
          {atk.notes}
        </div>
      )}
    </div>
  );
}

// ─── Expanded detail panel ────────────────────────────────────────────────────

function DamageTakenInput({ c, onCorrect }) {
  const [draft, setDraft] = useState(String(c.damage));
  useEffect(() => { setDraft(String(c.damage)); }, [c.damage]);
  function commit() {
    const n = Number(draft);
    const next = draft !== '' && Number.isSafeInteger(n) ? Math.min(c.maxHp, Math.max(0, n)) : c.damage;
    setDraft(String(next));
    if (next !== c.damage) onCorrect(c.id, next);
  }
  return <input type="number" className="hp-edit-input" min={0} max={c.maxHp} aria-label={`Correct damage taken for ${c.name}`}
    value={draft} onChange={e => setDraft(e.target.value)} onBlur={commit}
    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}
function CombatantExpand({ c, onUpdate, onCorrect, onToggleSlot, onSetSpellUses, onSetRechargeReady }) {
  if (isPlayer(c)) return (
    <div className="combatant-expand">
      <div className="expand-section-title">DM Notes</div>
      <FormattedText text={c.notes || 'No notes.'} />
    </div>
  );
  const currentHp = c.maxHp - c.damage;
  return (
    <div className="combatant-expand">
      <div className="expand-grid">
        <div className="combat-stat-column">
          {/* Ability scores */}
          {c.abilities && (
            <div className="expand-section">
              <div className="expand-section-title">Ability Scores</div>
              <AbilityGrid
                abilities={c.abilities}
                saves={c.template?.saves}
                showSaves={c.type === 'monster'}
              />
            </div>
          )}
          {/* Other speeds (fly, swim, climb, burrow) */}
          {c.type === 'monster' && hasOtherSpeeds(c.template) && (
            <div className="expand-section">
              <div className="expand-section-title">Speed</div>
              <div style={{ fontSize: 13, color: 'var(--text2)' }}>
                {speedText({ speed: c.speed, speeds: c.template.speeds })}
              </div>
            </div>
          )}

          {c.type === 'monster' && hasDefenses(c.template) && (
            <div className="expand-section">
              <div className="expand-section-title">Skills &amp; Defenses</div>
              <MonsterTraitsBlock monster={c.template} />
            </div>
          )}

          <details className="combat-edit-stats">
            <summary>Edit stats</summary>
            {/* HP */}
            <div className="expand-section">
              <div className="expand-section-title">Hit Points</div>
              <div className="hp-edit-row">
                <div className="hp-edit-field">
                  <span className="hp-edit-label">Max HP</span>
                  <input type="number" className="hp-edit-input" min={1} aria-label="Max HP" value={c.maxHp}
                    onChange={e => { const maxHp = Math.max(1, parseInt(e.target.value) || 1); onUpdate(c.id, { maxHp, damage: Math.min(c.damage, maxHp) }); }} />
                </div>
                <div className="hp-edit-field">
                  <span className="hp-edit-label">Damage Taken</span>
                  <DamageTakenInput c={c} onCorrect={onCorrect} />
                </div>
                <div className="hp-edit-field">
                  <span className="hp-edit-label">Current HP</span>
                  <div style={{ fontFamily: 'DM Mono, monospace', fontSize: 15, fontWeight: 500, padding: '6px 8px',
                    background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)',
                    textAlign: 'center', color: hpBarColor(hpStatus(currentHp, c.maxHp)) }}>
                    {currentHp}
                  </div>
                </div>
              </div>

            </div>

            {/* Armor class correction */}
            <div className="expand-section">
              <div className="expand-section-title">Armor Class</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <input
                  type="number"
                  min={1}
                  aria-label="Armor Class"
                  value={c.ac}
                  onChange={e => onUpdate(c.id, { ac: parseInt(e.target.value) || 10 })}
                  style={{ width: 72, textAlign: 'center', fontFamily: 'DM Mono, monospace', fontSize: 18, fontWeight: 500 }}
                />
              </div>
            </div>

            {/* Initiative — read-only */}
            <div className="expand-section">
              <div className="expand-section-title">Initiative</div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                <span style={{ fontFamily: 'DM Mono, monospace', fontSize: 22, fontWeight: 500, color: 'var(--text)' }}>
                  {c.initiative ?? '—'}
                </span>
                {c.initMod !== 0 && (
                  <span style={{ fontSize: 12, color: 'var(--text3)' }}>
                    (mod {c.initMod >= 0 ? `+${c.initMod}` : c.initMod})
                  </span>
                )}
              </div>
            </div>

          </details>
        </div>

        <div className="combat-stat-column">
          {(c.attacks?.length > 0 || (c.type === 'monster' && c.template?.multiattack)) && (
            <div className="expand-section">
              <div className="expand-section-title">Attacks</div>
              <AttacksBlock
                attacks={c.attacks ?? []}
                multiattack={c.type === 'monster' ? (c.template?.multiattack ?? null) : null}
                ownerName={c.baseName ?? c.name}
                spells={c.type === 'monster' ? (c.spells ?? []) : []}
                spellcasting={c.type === 'monster' ? (c.spellcasting ?? null) : null}
              />
            </div>
          )}

          {rechargeAbilitiesOf(c).length > 0 && (
            <div className="expand-section">
              <div className="expand-section-title">Recharge Abilities</div>
              <RechargeBlock
                abilities={rechargeAbilitiesOf(c)}
                spent={c.rechargeSpent ?? {}}
                onSetReady={(abilityId, ready) => onSetRechargeReady(c.id, abilityId, ready)}
              />
            </div>
          )}

          {c.spellSlots && Object.values(c.spellSlots).some(v => v > 0) && (
            <div className="expand-section">
              <div className="expand-section-title">Spell Slots</div>
              <div className="spell-slots-grid">
                {Object.entries(c.spellSlots).map(([lvl, total]) => {
                  if (!total) return null;
                  const used = c.usedSlots?.[lvl] || 0;
                  return (
                    <div className="slot-level" key={lvl}>
                      <span className="slot-level-label">Lvl {lvl}</span>
                      <SlotPips total={total} used={used} onToggle={() => onToggleSlot(c.id, lvl)} />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {c.type === 'monster' && c.spells?.length > 0 && (
            <div className="expand-section">
              <div className="expand-section-title">Spellcasting</div>
              <SpellcastingBlock
                spellcasting={c.spellcasting}
                spells={c.spells}
                usedSpells={c.usedSpells ?? {}}
                onSetUses={(spellId, used) => onSetSpellUses(c.id, spellId, used)}
                multiattack={c.template?.multiattack ?? null}
              />
            </div>
          )}

          {c.type !== 'monster' && c.spells?.length > 0 && (
            <div className="expand-section">
              <div className="expand-section-title">Spells</div>
              <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', overflow: 'hidden' }}>
                {c.spells.map((sp, i) => (
                  <AttackRowExpand key={i} atk={{ name: sp.name, notes: sp.description ?? sp.effect ?? '', damage: sp.damage ?? sp.effect ?? '' }} isLast={i === c.spells.length - 1} />
                ))}
              </div>
            </div>
          )}

          {c.notes && (
            <div className="expand-section">
              <div className="expand-section-title">Notes</div>
              <FormattedText text={c.notes} fontSize={12} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Recharge reminder (top of a monster's turn) ─────────────────────────────
// Yellow banner inside the active monster's row listing every recharge ability
// that was spent when its turn began. Roll a d6 here, or record a roll made at
// the table. Once everything is rolled it shrinks to a short results line and
// disappears when the turn ends.

function RechargeReminder({ c, onResolve, onRollAll }) {
  const abilities = rechargeAbilitiesOf(c);
  const pendingIds = c.rechargePending ?? [];
  const pending = abilities.filter(a => pendingIds.includes(a.id));
  const rolled = abilities.filter(a => c.rechargeRolls?.[a.id]);
  if (pending.length === 0 && rolled.length === 0) return null;
  const resolved = pending.length === 0;

  return (
    <div className={`recharge-reminder${resolved ? ' resolved' : ''}`} role="status">
      <div className="recharge-reminder-title">
        <span aria-hidden="true">🎲</span>
        <span style={{ flex: 1 }}>
          {resolved ? 'Recharge rolls' : 'Start of turn — roll to recharge'}
        </span>
        {pending.length > 1 && (
          <button type="button" className="btn-recharge-roll" onClick={onRollAll}>
            🎲 Roll all ({pending.length})
          </button>
        )}
      </div>

      {pending.map(a => (
        <div key={a.id} className="recharge-reminder-row">
          <strong>{a.name || 'Unnamed Ability'}</strong>
          <span style={{ fontSize: 11, opacity: 0.85 }}>({rechargeLabel(a)})</span>
          <span style={{ flex: 1 }} />
          <button type="button" className="btn-recharge-roll"
            onClick={() => onResolve(a.id, rollD6())}
            title={`Roll a d6 — ${rechargeShortLabel(a)} recharges it`}>
            🎲 Roll d6
          </button>
          <button type="button" className="btn-recharge-manual"
            onClick={() => onResolve(a.id, 'yes')}
            title="Rolled at the table and it recharged">
            Recharged
          </button>
          <button type="button" className="btn-recharge-manual"
            onClick={() => onResolve(a.id, 'no')}
            title="Rolled at the table and it is still spent">
            Still spent
          </button>
        </div>
      ))}

      {rolled.map(a => {
        const r = c.rechargeRolls[a.id];
        return (
          <div key={a.id} className="recharge-reminder-row" style={{ marginTop: resolved ? 4 : 8 }}>
            <span style={{ fontWeight: 600 }}>{a.name || 'Unnamed Ability'}</span>
            <span style={{ fontSize: 11, fontFamily: 'DM Mono, monospace', opacity: 0.85 }}>
              {r.roll != null ? `rolled ${r.roll} (needs ${rechargeShortLabel(a)})` : 'table roll'}
            </span>
            <span className={`recharge-chip ${r.success ? 'ready' : 'spent'}`}>
              {r.success ? 'Recharged ✓' : 'Still spent'}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ─── Strategy strip (under a monster's row) ──────────────────────────────────
// Opens automatically on the monster's turn; the DM can still collapse/expand it.
// The per-creature plan can be edited here for this combat only.

function CombatStrategy({ c, open, onToggle, triggers, onChangeInstance }) {
  const [editing, setEditing] = useState(false);
  const libHas = hasStrategy(c.strategy);
  const instHas = !!(c.instanceStrategy && c.instanceStrategy.trim());

  return (
    <div className="combat-strategy">
      <CollapsibleSection
        title="Strategy"
        open={open}
        onToggle={onToggle}
        highlight={triggers.retreat || triggers.wounded}
        badges={
          <>
            <TriggerChips triggers={triggers} />
            {instHas && !open && (
              <span style={{ fontSize: 11, color: 'var(--text3)' }}>· has plan</span>
            )}
          </>
        }
        actions={
          <button className="btn btn-ghost btn-sm" style={{ fontSize: 11, padding: '2px 8px' }}
            onClick={() => { if (!open) onToggle(); setEditing(e => !e); }}
            title="Edit this creature's plan for this combat only">
            {editing ? 'Done' : instHas ? 'Edit plan' : '+ Plan'}
          </button>
        }
      >
        <StrategyView
          strategy={libHas ? c.strategy : null}
          instanceNote={editing ? '' : c.instanceStrategy}
          instanceLabel={`Plan for ${c.name}`}
          triggers={triggers}
          emptyText={editing ? undefined : 'No strategy yet.'}
        />
        {editing && (
          <div style={{ marginTop: libHas ? 10 : 0 }}>
            <div className="strategy-instance-label" style={{ marginBottom: 4 }}>
              Plan for {c.name} <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0, color: 'var(--text3)' }}>(this combat only)</span>
            </div>
            <BulletTextarea
              compact
              rows={3}
              autoFocus
              value={c.instanceStrategy ?? ''}
              onChange={onChangeInstance}
            />
          </div>
        )}
      </CollapsibleSection>
    </div>
  );
}

// ─── Initiative input field ───────────────────────────────────────────────────

function InitInput({ value, onChange, style = {}, manual = false }) {
  return (
    <input
      type="number"
      min={manual ? undefined : 1}
      step={1}
      placeholder="—"
      value={value}
      onChange={e => onChange(manual ? e.target.value : clampInit(e.target.value))}
      onBlur={e => { if (!manual && e.target.value !== '' && parseInt(e.target.value) < 1) onChange('1'); }}
      style={{
        width: 72, textAlign: 'center',
        fontFamily: 'DM Mono, monospace', fontSize: 15, fontWeight: 500,
        ...style,
      }}
    />
  );
}

// ─── Add Monster Modal ────────────────────────────────────────────────────────

function AddMonsterModal({ monsters, onAdd, onClose }) {
  const [search, setSearch]         = useState('');
  const [selected, setSelected]     = useState(null);
  const [initiative, setInitiative] = useState('');

  const filtered = (monsters ?? []).filter(m =>
    m.name.toLowerCase().includes(search.toLowerCase())
  );

  function handleRoll() {
    if (!selected) return;
    const mod    = dexMod(selected.abilities);
    const rolled = Math.max(1, rollD20() + mod);
    setInitiative(String(rolled));
  }

  function handleConfirm() {
    const init = parseInt(initiative);
    if (!selected || !init || init < 1) return;
    onAdd(selected, init);
  }

  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 480 }}>
        <div className="modal-header">
          <span className="modal-title">Add Monster to Combat</span>
          <button className="btn-icon" onClick={onClose}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="modal-body">
          {/* Search */}
          <div style={{ marginBottom: 10 }}>
            <input
              type="text"
              placeholder="Search monsters…"
              value={search}
              autoFocus
              onChange={e => { setSearch(e.target.value); setSelected(null); setInitiative(''); }}
              style={{ width: '100%', padding: '8px 12px', fontSize: 13 }}
            />
          </div>

          {/* Monster list */}
          <div style={{
            maxHeight: 240, overflowY: 'auto',
            border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)',
            marginBottom: 16,
          }}>
            {filtered.length === 0 ? (
              <div style={{ padding: 16, color: 'var(--text3)', fontSize: 13, textAlign: 'center' }}>
                No monsters found.
              </div>
            ) : (
              filtered.map((m, i) => {
                const isSelected = selected?.id === m.id;
                return (
                  <button
                    key={m.id}
                    onClick={() => { setSelected(m); setInitiative(''); }}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      width: '100%', padding: '9px 12px', textAlign: 'left',
                      background: isSelected ? 'var(--accent-bg)' : 'transparent',
                      border: 'none',
                      borderBottom: i < filtered.length - 1 ? '1px solid var(--border)' : 'none',
                      cursor: 'pointer', transition: 'background 0.1s',
                    }}
                    onMouseEnter={e => { if (!isSelected) e.currentTarget.style.background = 'var(--surface2)'; }}
                    onMouseLeave={e => { if (!isSelected) e.currentTarget.style.background = 'transparent'; }}
                  >
                    <div className="combatant-dot dot-monster"
                      style={{ flexShrink: 0, ...(m.isAlly ? { background: 'var(--green)' } : {}) }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{
                        fontSize: 13, fontWeight: isSelected ? 600 : 500,
                        color: isSelected ? 'var(--accent-text)' : 'var(--text)',
                        whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                      }}>
                        {m.name}
                        {m.isAlly && (
                          <span className="tag tag-green" style={{ fontSize: 9, marginLeft: 6 }}>Ally</span>
                        )}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 1 }}>
                        {[[m.size, m.type].filter(Boolean).join(' '), m.cr !== undefined && `CR ${m.cr}`, m.hp && `${m.hp} HP`].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                    {isSelected && (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--accent)', flexShrink: 0 }}>
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    )}
                  </button>
                );
              })
            )}
          </div>

          {/* Initiative — shown once a monster is selected */}
          {selected && (
            <div style={{ marginBottom: 20 }}>
              <div style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text3)', marginBottom: 6 }}>
                Initiative for {selected.name}
                {dexMod(selected.abilities) !== 0 && (
                  <span style={{ fontWeight: 400, textTransform: 'none', marginLeft: 6, color: 'var(--text3)' }}>
                    (DEX mod {dexMod(selected.abilities) >= 0 ? `+${dexMod(selected.abilities)}` : dexMod(selected.abilities)})
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  type="number"
                  min={1}
                  placeholder="—"
                  value={initiative}
                  autoFocus
                  onChange={e => setInitiative(clampInit(e.target.value))}
                  style={{ width: 80, textAlign: 'center', fontFamily: 'DM Mono, monospace', fontSize: 18, fontWeight: 500 }}
                />
                <button className="btn btn-ghost btn-sm" onClick={handleRoll}>
                  🎲 Roll
                </button>
              </div>
            </div>
          )}

          <button
            className="btn btn-accent btn-full"
            onClick={handleConfirm}
            disabled={!selected || !initiative || parseInt(initiative) < 1}
          >
            Add to Combat
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Action Modal — 3-step attack/heal flow ───────────────────────────────────

// One attack in the action picker. Orange left edge + tag = Multiattack option.
function AttackPickButton({ atk, multi, onPick }) {
  const a = normalizeAttack(atk);
  const line = [
    `${a.hitBonus >= 0 ? '+' : ''}${a.hitBonus ?? 0} to hit`,
    attackReachText(a),
    attackDamageText(a),
  ].filter(Boolean).join(' · ');
  return (
    <button onClick={onPick}
      style={{
        display: 'flex', alignItems: 'center', gap: 10,
        padding: '10px 14px', borderRadius: 'var(--radius-sm)',
        border: '1px solid var(--border)', background: 'var(--surface)',
        borderLeft: multi ? '3px solid var(--orange)' : '1px solid var(--border)',
        cursor: 'pointer', textAlign: 'left', width: '100%',
        transition: 'background 0.1s',
      }}
      onMouseEnter={e => e.currentTarget.style.background = 'var(--surface2)'}
      onMouseLeave={e => e.currentTarget.style.background = 'var(--surface)'}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{a.name || 'Unnamed Attack'}</span>
          <span className="tag tag-blue" style={{ fontSize: 9 }}>{attackKindLabel(a)}</span>
          {multi && <span className="tag tag-orange" style={{ fontSize: 9 }}>Multiattack</span>}
        </div>
        <div style={{ fontSize: 11, color: 'var(--text3)', fontFamily: 'DM Mono, monospace', marginTop: 1 }}>
          {line}
        </div>
      </div>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--text3)', flexShrink: 0 }}>
        <polyline points="9 18 15 12 9 6" />
      </svg>
    </button>
  );
}

// One monster spell in the action picker. `left` is null for At Will spells.
// Multiattack spell options get the same orange edge and tag as attacks.
function SpellPickButton({ sp, spellcasting, left, multi, onPick }) {
  const exhausted = left === 0;
  const defense = spellDefenseLine(sp, spellcasting);
  return (
    <button disabled={exhausted}
      onClick={() => !exhausted && onPick()}
      title={exhausted ? 'No uses left today — restore a pip in the expanded panel to cast again' : ''}
      style={{
        display: 'flex', alignItems: 'center', gap: 10,
        padding: '10px 14px', borderRadius: 'var(--radius-sm)',
        border: '1px solid var(--border)', background: 'var(--surface)',
        borderLeft: multi ? '3px solid var(--orange)' : '1px solid var(--border)',
        cursor: exhausted ? 'not-allowed' : 'pointer', textAlign: 'left', width: '100%',
        transition: 'background 0.1s', opacity: exhausted ? 0.5 : 1,
      }}
      onMouseEnter={e => { if (!exhausted) e.currentTarget.style.background = 'var(--surface2)'; }}
      onMouseLeave={e => e.currentTarget.style.background = 'var(--surface)'}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{sp.name || 'Unnamed Spell'}</span>
          <span className="tag tag-purple" style={{ fontSize: 9 }}>{multi ? `Spell · ${spellFrequencyLabel(sp)}` : spellFrequencyLabel(sp)}</span>
          {sp.castLevel ? <span className="tag tag-gray" style={{ fontSize: 9 }}>Lvl {sp.castLevel}</span> : null}
          {sp.concentration && <span className="tag tag-amber" style={{ fontSize: 9 }}>⟳ Conc.</span>}
          {multi && <span className="tag tag-orange" style={{ fontSize: 9 }}>Multiattack</span>}
        </div>
        <div style={{ fontSize: 11, color: 'var(--text3)', fontFamily: 'DM Mono, monospace', marginTop: 1 }}>
          {[defense, sp.effect].filter(Boolean).join(' · ') || '—'}
        </div>
      </div>
      {left !== null && (
        <span style={{ fontSize: 11, fontFamily: 'DM Mono, monospace', flexShrink: 0,
          color: exhausted ? 'var(--accent)' : 'var(--purple-text)' }}>
          {exhausted ? 'none left' : `${left}/${sp.usesPerDay} left`}
        </span>
      )}
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--text3)', flexShrink: 0 }}>
        <polyline points="9 18 15 12 9 6" />
      </svg>
    </button>
  );
}

// One recharge ability in the action picker. Spent abilities can't be picked.
function RechargePickButton({ ab, spent, onPick }) {
  const line = [ab.area, rechargeDefenseLine(ab), rechargeDamageText(ab)].filter(Boolean).join(' · ');
  const actionType = SPELL_ACTION_TYPES.find(t => t.id === ab.actionType);
  return (
    <button disabled={spent}
      onClick={() => !spent && onPick()}
      title={spent ? 'Spent — roll to recharge at the start of this monster\'s turn, or mark it ready in the expanded panel' : ''}
      style={{
        display: 'flex', alignItems: 'center', gap: 10,
        padding: '10px 14px', borderRadius: 'var(--radius-sm)',
        border: '1px solid var(--border)', background: 'var(--surface)',
        borderLeft: '3px solid var(--yellow)',
        cursor: spent ? 'not-allowed' : 'pointer', textAlign: 'left', width: '100%',
        transition: 'background 0.1s', opacity: spent ? 0.5 : 1,
      }}
      onMouseEnter={e => { if (!spent) e.currentTarget.style.background = 'var(--surface2)'; }}
      onMouseLeave={e => e.currentTarget.style.background = 'var(--surface)'}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{ab.name || 'Unnamed Ability'}</span>
          <span className="tag tag-yellow" style={{ fontSize: 9 }}>{rechargeLabel(ab)}</span>
          {ab.actionType !== 'action' && (
            <span className="tag tag-blue" style={{ fontSize: 9 }}>{actionType?.label}</span>
          )}
        </div>
        <div style={{ fontSize: 11, color: 'var(--text3)', fontFamily: 'DM Mono, monospace', marginTop: 1 }}>
          {line || '—'}
        </div>
      </div>
      <span className={`recharge-chip ${spent ? 'spent' : 'ready'}`} style={{ flexShrink: 0 }}>
        {spent ? 'Spent' : 'Ready'}
      </span>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--text3)', flexShrink: 0 }}>
        <polyline points="9 18 15 12 9 6" />
      </svg>
    </button>
  );
}

function ActionModal({ attacker, combatants, onApply, onSpendSpell, onSpendRecharge, onLog, onClose }) {
  const [step, setStep]           = useState('action');
  const [selectedAction, setSelectedAction] = useState(null);
  const [selectedTarget, setSelectedTarget] = useState(null);
  const [damageVal, setDamageVal] = useState('');
  const [healVal, setHealVal]     = useState('');
  const [tempHpVal, setTempHpVal] = useState('');
  const [rolledBreakdown, setRolledBreakdown] = useState('');
  const [defenseLines, setDefenseLines] = useState([]); // [{ type, raw, final, response }]
  // Condition flow
  const [conditionId, setConditionId] = useState('');
  const [conditionExpiry, setConditionExpiry] = useState(DEFAULT_EXPIRATION);
  const [conditionLevel, setConditionLevel] = useState('1');
  // Multiattack: how many of this turn's Multiattack attacks have been resolved
  const [maMade, setMaMade] = useState(0);
  // Recharge abilities can hit several targets with one roll (a breath weapon's
  // cone): the raw roll is kept and re-applied to each target's defenses.
  const [lastRolled, setLastRolled]       = useState(null); // [{ type, amount, breakdown }] before saves/defenses
  const [savedHalf, setSavedHalf]         = useState(false);
  const [rechargeUsed, setRechargeUsed]   = useState(false);
  const [hitTargetIds, setHitTargetIds]   = useState([]);

  const attacks = (attacker.attacks ?? []).map(normalizeAttack);
  const isMonster = attacker.type === 'monster';
  const multiattack = isMonster ? (attacker.template?.multiattack ?? null) : null;
  const maCount = multiattack?.count ?? 0;
  const maOptions = multiattack ? attacks.filter(a => a.multiattack) : [];
  const otherAttacks = multiattack ? attacks.filter(a => !a.multiattack) : attacks;
  // Action spells marked for Multiattack (e.g. a cantrip cast in place of an attack).
  const maSpellOptions = multiattack ? multiattackSpellOptions(attacker.spells ?? []) : [];
  const maSpellIds = new Set(maSpellOptions.map(sp => sp.id));
  // True while resolving an attack or spell picked from the Multiattack options.
  const inMultiattack = !!multiattack && !!selectedAction?.fromMultiattack;
  // Recharge abilities (breath weapons and the like).
  const rechargeAbilities = isMonster ? rechargeAbilitiesOf(attacker) : [];
  const isRecharge = selectedAction?.actionType === 'recharge';
  const rechargeHasSave = isRecharge && selectedAction?.defenseType === 'save';

  // Damage components of the chosen action. Attacks can carry several damage
  // types; spells and custom actions have a single expression, typed when the
  // spell's effect text names a damage type ("3d6 fire damage").
  const damageParts = selectedAction?.actionType === 'attack'
    ? attackDamageParts(selectedAction)
    : isRecharge
    ? rechargeDamageParts(selectedAction)
    : (selectedAction?.damage
        ? [{ dice: selectedAction.damage, type: selectedAction.damageType ?? '', average: diceAverage(selectedAction.damage) }]
        : []);
  const targetDefenses = selectedTarget?.template ?? null;
  const notedDefenses = damageParts
    .map(p => ({ type: p.type, response: damageResponse(targetDefenses, p.type) }))
    .filter((d, i, arr) => d.response !== 'normal' && arr.findIndex(x => x.type === d.type) === i);
  const conditionImmune = new Set(targetDefenses?.conditionImmunities ?? []);
  // Players keep the old list (spells with an effect); monsters list every spell
  // except the ones already shown under Multiattack Options.
  const spells  = isMonster
    ? (attacker.spells ?? []).filter(sp => !maSpellIds.has(sp.id))
    : (attacker.spells ?? []).filter(s => s.effect || s.damage);
  const hasActions = attacks.length > 0 || spells.length > 0 || maSpellOptions.length > 0 || rechargeAbilities.length > 0;
  const isMonsterSpell = selectedAction?.actionType === 'spell' && !!selectedAction?.monsterSpell;

  function usesLeft(sp) {
    if (!isLimitedSpell(sp)) return null;
    return Math.max(0, sp.usesPerDay - (attacker.usedSpells?.[sp.id] ?? 0));
  }

  function pickMonsterSpell(sp, fromMultiattack = false) {
    setSelectedAction({
      ...sp, actionType: 'spell', monsterSpell: true, fromMultiattack,
      damage: diceFromText(sp.effect), damageType: damageTypeFromText(sp.effect),
    });
    setStep('target');
  }

  function pickAttack(atk, fromMultiattack = false) {
    setSelectedAction({ ...atk, actionType: 'attack', fromMultiattack });
    setStep('target');
  }

  function pickRecharge(ab) {
    setSelectedAction({ ...ab, actionType: 'recharge' });
    setLastRolled(null);
    setRechargeUsed(false);
    setHitTargetIds([]);
    setStep('target');
  }

  // Cast a spell that has no target (Misty Step, Shield…): spend the use, then
  // either close or, inside Multiattack, move on to the next attack.
  function castWithoutTarget() {
    if (isMonsterSpell) onSpendSpell(attacker.id, selectedAction.id, null);
    if (isRecharge) {
      if (!rechargeUsed) onSpendRecharge(attacker.id, selectedAction.id, null);
      onClose();
      return;
    }
    finishAction();
  }

  // Mark the recharge ability spent the first time it is resolved against anyone.
  function spendRechargeOnce(targetName) {
    if (!isRecharge || rechargeUsed) return;
    onSpendRecharge(attacker.id, selectedAction.id, targetName);
    setRechargeUsed(true);
  }

  // After resolving one target of a recharge ability, go back to the target list
  // so more creatures in the area can be resolved with the same roll.
  function nextRechargeTarget() {
    setHitTargetIds(ids => [...ids, selectedTarget.id]);
    setSelectedTarget(null);
    resetResolve();
    setStep('target');
  }

  const targets  = combatants.filter(c =>
    c.id !== attacker.id && !isDefeated(c) && !(isRecharge && hitTargetIds.includes(c.id)));
  const players  = targets.filter(c => sideOf(c) === 'player');
  const allies   = targets.filter(c => sideOf(c) === 'ally');
  const enemies  = targets.filter(c => sideOf(c) === 'enemy');

  // Total the rolled (or average) amount of each damage part, then apply the
  // target's resistances and immunities type by type.
  // `half` halves each part first (a successful save for half damage), before
  // resistances and vulnerabilities are applied.
  function setDamageFrom(rolled, target = selectedTarget, half = savedHalf) {
    const adjusted = half
      ? rolled.map(r => ({ ...r, amount: Math.floor((r.amount ?? 0) / 2), breakdown: `½(${r.breakdown})` }))
      : rolled;
    const { total, lines } = applyDamageDefenses(adjusted, target?.template ?? null);
    setLastRolled(rolled);
    setDamageVal(String(total));
    setRolledBreakdown(adjusted.map(r => `${r.breakdown}${r.type ? ` ${r.type}` : ''}`).join(' + '));
    setDefenseLines(lines.filter(l => l.response !== 'normal'));
  }

  function toggleSavedHalf() {
    const next = !savedHalf;
    setSavedHalf(next);
    if (lastRolled) setDamageFrom(lastRolled, selectedTarget, next);
  }

  function handleRoll() {
    setDamageFrom(damageParts.map(p => {
      const { total, breakdown } = rollDiceExpr(p.dice);
      return { type: p.type, amount: total, breakdown };
    }));
  }

  function handleAverage() {
    setDamageFrom(damageParts.map(p => ({ type: p.type, amount: p.average ?? 0, breakdown: `avg ${p.average ?? 0}` })));
  }

  function resetResolve() {
    setDamageVal(''); setHealVal(''); setTempHpVal('');
    setRolledBreakdown(''); setDefenseLines([]);
    setConditionId(''); setConditionExpiry(DEFAULT_EXPIRATION); setConditionLevel('1');
    setSavedHalf(false);
  }

  // After a Multiattack attack, go back to the picker for the next one until
  // every attack is used; anything else closes the modal.
  function finishAction() {
    if (inMultiattack && maMade + 1 < maCount) {
      setMaMade(n => n + 1);
      setSelectedAction(null);
      setSelectedTarget(null);
      setLastRolled(null);
      resetResolve();
      setStep('action');
    } else {
      onClose();
    }
  }

  function handleApply() {
    const dmg    = parseInt(damageVal) || 0;
    const heal   = parseInt(healVal) || 0;
    const tmpHp  = parseInt(tempHpVal) || 0;
    if (!selectedTarget || (conditionId && !validExpiration(conditionExpiry, combatants, selectedTarget.id))) return;
    if (isMonsterSpell) onSpendSpell(attacker.id, selectedAction.id, selectedTarget.name);
    spendRechargeOnce(selectedTarget.name);
    onApply(selectedTarget.id, dmg, heal, tmpHp, selectedAction, attacker, conditionId || null, { ...conditionExpiry, level: conditionId === 'exhaustion' ? Number(conditionLevel) : undefined });
    if (isRecharge) {
      if (!dmg && !heal && !tmpHp && !conditionId) {
        onLog?.(`${attacker.name} → ${selectedTarget.name} [${selectedAction.name}]: no effect`);
      }
      nextRechargeTarget();
      return;
    }
    finishAction();
  }

  function handleMiss() {
    if (!selectedTarget) return;
    spendRechargeOnce(selectedTarget.name);
    onLog?.(`${attacker.name} → ${selectedTarget.name} [${selectedAction?.name ?? 'attack'}]: miss`);
    if (isRecharge) { nextRechargeTarget(); return; }
    finishAction();
  }

  const stepTitle = {
    action: `${attacker.name} — Choose Action`,
    target: `${selectedAction?.name ?? 'Action'} — ${isRecharge && rechargeUsed ? 'Next Target' : 'Choose Target'}`,
    damage: `${selectedAction?.name ?? 'Action'} → ${selectedTarget?.name ?? '?'} — Resolve`,
  }[step];

  // ─── Target group renderer ────────────────────────────────────────────────
  function TargetButton({ t }) {
    const tHp = isPlayer(t) ? null : t.maxHp - t.damage;
    const tStatus = hpStatus(tHp, t.maxHp);
    return (
      <button key={t.id}
        onClick={() => {
          setSelectedTarget(t);
          resetResolve();
          // Recharge abilities reuse the first target's roll (one roll for the whole area).
          if (isRecharge && lastRolled) setDamageFrom(lastRolled, t, false);
          setStep('damage');
        }}
        style={{
          display: 'flex', alignItems: 'center', gap: 10,
          padding: '10px 14px', borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border)', background: 'var(--surface)',
          cursor: 'pointer', textAlign: 'left', width: '100%',
          transition: 'background 0.1s',
        }}
        onMouseEnter={e => e.currentTarget.style.background = 'var(--surface2)'}
        onMouseLeave={e => e.currentTarget.style.background = 'var(--surface)'}
      >
        <div className={`combatant-dot ${t.type === 'player' ? 'dot-player' : 'dot-monster'}`}
          style={{ flexShrink: 0, ...sideDotStyle(t) }} />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{t.name}</div>
          <div style={{ fontSize: 11, color: 'var(--text3)', fontFamily: 'DM Mono, monospace', marginTop: 1 }}>
            AC {t.ac === '' ? '—' : t.ac ?? '—'}{!isPlayer(t) && ` · HP ${tHp}/${t.maxHp}`}
            {t.conditions.length > 0 && ` · ${t.conditions.map(conditionLabel).join(', ')}`}
          </div>
        </div>
        {!isPlayer(t) && <div style={{ width: 60 }}>
          <div className="hp-bar-track">
            <div className="hp-bar-fill" style={{ width: `${Math.max(0, tHp / t.maxHp) * 100}%`, background: hpBarColor(tStatus) }} />
          </div>
        </div>}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--text3)', flexShrink: 0 }}>
          <polyline points="9 18 15 12 9 6" />
        </svg>
      </button>
    );
  }

  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 480 }}>
        <div className="modal-header">
          <span className="modal-title">{stepTitle}</span>
          <button className="btn-icon" onClick={onClose}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="modal-body">

          {/* ── Step 1: Action picker ── */}
          {step === 'action' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {/* Multiattack tracker */}
              {multiattack && (
                <div style={{
                  border: '1px solid var(--orange)', background: 'var(--orange-bg)',
                  borderRadius: 'var(--radius-sm)', padding: '10px 14px', marginBottom: 4,
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{ flex: 1, fontSize: 12, color: 'var(--text2)', lineHeight: 1.5 }}>
                      <span style={{ fontWeight: 700, fontStyle: 'italic', color: 'var(--orange-text)' }}>Multiattack. </span>
                      {multiattackText(multiattack, attacks, attacker.baseName ?? attacker.name, attacker.spells ?? [])}
                    </div>
                    <div className="slot-pips" style={{ flexShrink: 0 }} title={`${maMade} of ${maCount} attacks made`}>
                      {Array.from({ length: maCount }).map((_, i) => (
                        <div key={i} className="slot-pip" style={{
                          cursor: 'default', borderColor: 'var(--orange)',
                          background: i < maMade ? 'var(--orange)' : 'transparent',
                        }} />
                      ))}
                    </div>
                  </div>
                  {maMade > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
                      <span style={{ flex: 1, fontSize: 12, fontWeight: 600, color: 'var(--orange-text)' }}>
                        Attack {maMade + 1} of {maCount} — choose the next attack
                      </span>
                      <button className="btn btn-ghost btn-sm" onClick={onClose}>End Multiattack</button>
                    </div>
                  )}
                </div>
              )}

              {(maOptions.length > 0 || maSpellOptions.length > 0) && (
                <>
                  <div className="section-heading" style={{ marginTop: 0, color: 'var(--orange-text)' }}>
                    Multiattack Options · {numberWord(maCount)} attacks
                  </div>
                  {maOptions.map((atk, i) => (
                    <AttackPickButton key={atk.id || i} atk={atk} multi
                      onPick={() => pickAttack(atk, true)} />
                  ))}
                  {maSpellOptions.map(sp => (
                    <SpellPickButton key={sp.id} sp={sp} spellcasting={attacker.spellcasting}
                      left={usesLeft(sp)} multi onPick={() => pickMonsterSpell(sp, true)} />
                  ))}
                </>
              )}

              {otherAttacks.length > 0 && (
                <>
                  <div className="section-heading" style={{ marginTop: (maOptions.length > 0 || maSpellOptions.length > 0) ? 8 : 0 }}>
                    {(maOptions.length > 0 || maSpellOptions.length > 0) ? 'Other Attacks' : 'Attacks'}
                  </div>
                  {otherAttacks.map((atk, i) => (
                    <AttackPickButton key={atk.id || i} atk={atk}
                      onPick={() => pickAttack(atk)} />
                  ))}
                </>
              )}

              {rechargeAbilities.length > 0 && (
                <>
                  <div className="section-heading" style={{
                    marginTop: (attacks.length > 0 || maSpellOptions.length > 0) ? 8 : 0,
                    color: 'var(--yellow-text)',
                  }}>
                    Recharge Abilities
                  </div>
                  {rechargeAbilities.map(ab => (
                    <RechargePickButton key={ab.id} ab={ab}
                      spent={!!attacker.rechargeSpent?.[ab.id]}
                      onPick={() => pickRecharge(ab)} />
                  ))}
                </>
              )}

              {isMonster && spells.length > 0 && SPELL_ACTION_TYPES.map((type, ti) => {
                const list = spells
                  .filter(sp => (sp.actionType ?? 'action') === type.id)
                  .sort((a, b) =>
                    (isLimitedSpell(a) ? 1 : 0) - (isLimitedSpell(b) ? 1 : 0) ||
                    (b.usesPerDay ?? 0) - (a.usesPerDay ?? 0) ||
                    (a.name ?? '').localeCompare(b.name ?? ''));
                if (list.length === 0) return null;
                return (
                  <div key={type.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div className="section-heading" style={{ marginTop: (attacks.length > 0 || maSpellOptions.length > 0 || rechargeAbilities.length > 0 || ti > 0) ? 8 : 0 }}>
                      Spells — {type.label}
                    </div>
                    {list.map(sp => (
                      <SpellPickButton key={sp.id} sp={sp} spellcasting={attacker.spellcasting}
                        left={usesLeft(sp)} onPick={() => pickMonsterSpell(sp)} />
                    ))}
                  </div>
                );
              })}

              {!isMonster && spells.length > 0 && (
                <>
                  <div className="section-heading" style={{ marginTop: attacks.length > 0 ? 8 : 0 }}>
                    {hasActions ? 'Other' : 'Actions'}
                  </div>
                  {spells.map((sp, i) => (
                    <button key={i} onClick={() => { setSelectedAction({ ...sp, actionType: 'spell' }); setStep('target'); }}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 10,
                        padding: '10px 14px', borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border)', background: 'var(--surface)',
                        cursor: 'pointer', textAlign: 'left', width: '100%',
                        transition: 'background 0.1s',
                      }}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--surface2)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'var(--surface)'}
                    >
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{sp.name}</div>
                        <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 1 }}>
                          {sp.effect ?? sp.damage ?? ''}
                        </div>
                      </div>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--text3)', flexShrink: 0 }}>
                        <polyline points="9 18 15 12 9 6" />
                      </svg>
                    </button>
                  ))}
                </>
              )}

              {/* Custom / Other */}
              <div className="section-heading" style={{ marginTop: hasActions ? 8 : 0 }}>Other</div>
              <button onClick={() => { setSelectedAction({ name: 'Custom', actionType: 'custom', damage: '' }); setStep('target'); }}
                style={{
                  display: 'flex', alignItems: 'center', gap: 10,
                  padding: '10px 14px', borderRadius: 'var(--radius-sm)',
                  border: '1px dashed var(--border-strong)', background: 'var(--surface)',
                  cursor: 'pointer', textAlign: 'left', width: '100%',
                  transition: 'background 0.1s',
                }}
                onMouseEnter={e => e.currentTarget.style.background = 'var(--surface2)'}
                onMouseLeave={e => e.currentTarget.style.background = 'var(--surface)'}
              >
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Custom / Other</div>
                  <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 1 }}>Unarmed strike, special ability, or manual entry</div>
                </div>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--text3)', flexShrink: 0 }}>
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>

              {/* Unlisted */}
              <button onClick={() => { setSelectedAction({ name: 'Unlisted', actionType: 'unlisted', damage: '' }); setStep('target'); }}
                style={{
                  display: 'flex', alignItems: 'center', gap: 10,
                  padding: '10px 14px', borderRadius: 'var(--radius-sm)',
                  border: '1px dashed var(--border-strong)', background: 'var(--surface)',
                  cursor: 'pointer', textAlign: 'left', width: '100%',
                  transition: 'background 0.1s',
                }}
                onMouseEnter={e => e.currentTarget.style.background = 'var(--surface2)'}
                onMouseLeave={e => e.currentTarget.style.background = 'var(--surface)'}
              >
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Unlisted</div>
                  <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 1 }}>Bonus action, reaction, legendary action, or other</div>
                </div>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--text3)', flexShrink: 0 }}>
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>
            </div>
          )}

          {/* ── Step 2: Target picker — separated by type ── */}
          {step === 'target' && (
            <div>
              {!(isRecharge && rechargeUsed) && (
                <button className="btn btn-ghost btn-sm" style={{ marginBottom: 12 }} onClick={() => setStep('action')}>← Back</button>
              )}
              {isRecharge && rechargeUsed && (
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12,
                  padding: '10px 14px', borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--yellow)', background: 'var(--yellow-bg)', color: 'var(--yellow-text)',
                }}>
                  <div style={{ flex: 1, fontSize: 12, lineHeight: 1.5 }}>
                    <strong>{selectedAction.name}</strong> used on {hitTargetIds.length} target{hitTargetIds.length === 1 ? '' : 's'}.
                    {' '}Pick anyone else caught in it{lastRolled ? ' — the same roll is applied' : ''}, or finish.
                  </div>
                  <button className="btn btn-accent btn-sm" onClick={onClose}>Done</button>
                </div>
              )}
              {isRecharge && !rechargeUsed && (
                <button
                  onClick={castWithoutTarget}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12,
                    padding: '10px 14px', borderRadius: 'var(--radius-sm)',
                    border: '1px dashed var(--yellow)', background: 'var(--yellow-bg)',
                    cursor: 'pointer', textAlign: 'left', width: '100%',
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--yellow-text)' }}>Use without a target</div>
                    <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 1 }}>
                      Nobody is caught in it — it is still spent until it recharges
                    </div>
                  </div>
                </button>
              )}
              {isMonsterSpell && (
                <button
                  onClick={castWithoutTarget}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12,
                    padding: '10px 14px', borderRadius: 'var(--radius-sm)',
                    border: '1px dashed var(--purple)', background: 'var(--purple-bg)',
                    cursor: 'pointer', textAlign: 'left', width: '100%',
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--purple-text)' }}>Cast without a target</div>
                    <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 1 }}>
                      Self, area or utility spell{isLimitedSpell(selectedAction) ? ' — uses 1 of today\'s casts' : ''}
                    </div>
                  </div>
                </button>
              )}
              {targets.length === 0 ? (
                <div className="empty-state" style={{ padding: 24 }}>
                  {isRecharge && rechargeUsed ? 'No other targets left.' : 'No valid targets — all other combatants are down.'}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {players.length > 0 && (
                    <>
                      <div className="section-heading" style={{ marginTop: 0 }}>Players</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {players.map(t => <TargetButton key={t.id} t={t} />)}
                      </div>
                    </>
                  )}
                  {allies.length > 0 && (
                    <>
                      <div className="section-heading" style={{ marginTop: players.length > 0 ? 4 : 0 }}>Allies</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {allies.map(t => <TargetButton key={t.id} t={t} />)}
                      </div>
                    </>
                  )}
                  {enemies.length > 0 && (
                    <>
                      <div className="section-heading" style={{ marginTop: (players.length > 0 || allies.length > 0) ? 4 : 0 }}>Enemies</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {enemies.map(t => <TargetButton key={t.id} t={t} />)}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ── Step 3: Resolve (damage / heal / temp HP / condition) ── */}
          {step === 'damage' && selectedTarget && (
            <div>
              <button className="btn btn-ghost btn-sm" style={{ marginBottom: 16 }} onClick={() => setStep('target')}>← Back</button>

              {/* Summary */}
              <div style={{ background: 'var(--surface2)', borderRadius: 'var(--radius-sm)', padding: '10px 14px', marginBottom: 16,
                display: 'flex', alignItems: 'center', gap: 10 }}>
                <div className={`combatant-dot ${selectedTarget.type === 'player' ? 'dot-player' : 'dot-monster'}`}
                  style={sideDotStyle(selectedTarget)} />
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{selectedTarget.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--text3)', fontFamily: 'DM Mono, monospace' }}>
                    AC {selectedTarget.ac === '' ? '—' : selectedTarget.ac ?? '—'}{!isPlayer(selectedTarget) && ` · HP ${selectedTarget.maxHp - selectedTarget.damage}/${selectedTarget.maxHp}`}
                  </div>
                </div>
              </div>

              {isRecharge && (rechargeDefenseLine(selectedAction) || selectedAction.description) && (
                <div style={{
                  fontSize: 12, color: 'var(--yellow-text)', background: 'var(--yellow-bg)',
                  border: '1px solid var(--yellow)', borderRadius: 'var(--radius-sm)',
                  padding: '8px 12px', marginTop: -6, marginBottom: 16, lineHeight: 1.5,
                }}>
                  {rechargeDefenseLine(selectedAction) && (
                    <div style={{ fontFamily: 'DM Mono, monospace', fontWeight: 600 }}>{rechargeDefenseLine(selectedAction)}</div>
                  )}
                  {selectedAction.description && (
                    <div style={{ color: 'var(--text2)', marginTop: 2 }}>{selectedAction.description}</div>
                  )}
                </div>
              )}

              {/* Damage row */}
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text3)', marginBottom: 6 }}>
                  Damage
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                  <input
                    type="number"
                    min={0}
                    placeholder="0"
                    value={damageVal}
                    onChange={e => setDamageVal(e.target.value)}
                    style={{ flex: 1, padding: '8px 12px', fontSize: 20, fontFamily: 'DM Mono, monospace', fontWeight: 500, textAlign: 'center' }}
                  />
                  {damageParts.length > 0 && (
                    <>
                      <button className="btn btn-ghost" onClick={handleRoll} style={{ flexShrink: 0 }}>
                        🎲 Roll {damageParts.map(p => p.dice).join(' + ')}
                      </button>
                      {damageParts.every(p => p.average !== null && p.average !== undefined) && (
                        <button className="btn btn-ghost" onClick={handleAverage} style={{ flexShrink: 0 }}
                          title="Use the average damage">
                          Avg {damageParts.reduce((s, p) => s + p.average, 0)}
                        </button>
                      )}
                    </>
                  )}
                </div>
                {damageParts.length > 1 && !rolledBreakdown && (
                  <div style={{ fontSize: 11, color: 'var(--text3)', fontFamily: 'DM Mono, monospace', marginTop: 4 }}>
                    {damageParts.map(p => `${p.dice} ${p.type}`).join(' + ')}
                  </div>
                )}
                {rolledBreakdown && (
                  <div style={{ fontSize: 11, color: 'var(--text3)', fontFamily: 'DM Mono, monospace', marginTop: 4 }}>
                    = {rolledBreakdown}
                  </div>
                )}
                {rechargeHasSave && damageParts.length > 0 && (
                  <label style={{
                    display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 8,
                    fontSize: 12, color: lastRolled ? 'var(--text2)' : 'var(--text3)',
                    cursor: lastRolled ? 'pointer' : 'not-allowed', userSelect: 'none',
                  }}
                  title={lastRolled ? 'Halve the roll for a successful save' : 'Roll or use the average first'}>
                    <input type="checkbox" checked={savedHalf} disabled={!lastRolled}
                      onChange={toggleSavedHalf} style={{ width: 'auto', accentColor: 'var(--yellow)' }} />
                    Made the save{selectedAction.onSave ? ` (${selectedAction.onSave})` : ' (half damage)'}
                  </label>
                )}
                {defenseLines.length > 0 ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                    {defenseLines.map(l => (
                      <span key={l.type} className={`tag ${DAMAGE_RESPONSE_LABELS[l.response]?.tag ?? 'tag-gray'}`} style={{ fontSize: 10 }}>
                        {damageTypeLabel(l.type)} {DAMAGE_RESPONSE_LABELS[l.response]?.verb ?? l.response}: {l.raw} → {l.final}
                      </span>
                    ))}
                  </div>
                ) : notedDefenses.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                    {notedDefenses.map(d => (
                      <span key={d.type} className={`tag ${DAMAGE_RESPONSE_LABELS[d.response]?.tag ?? 'tag-gray'}`} style={{ fontSize: 10 }}>
                        {selectedTarget.name} is {DAMAGE_RESPONSE_LABELS[d.response]?.phrase ?? d.response} {damageTypeLabel(d.type)}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Healing row */}
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--green)', marginBottom: 6 }}>
                  Healing
                </div>
                <input
                  type="number"
                  min={0}
                  placeholder="0"
                  value={healVal}
                  onChange={e => setHealVal(e.target.value)}
                  style={{ width: '100%', padding: '8px 12px', fontSize: 18, fontFamily: 'DM Mono, monospace', fontWeight: 500, textAlign: 'center' }}
                />
              </div>

              {/* Temp HP row */}
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--blue)', marginBottom: 6 }}>
                  Add Temp HP
                </div>
                <input
                  type="number"
                  min={0}
                  placeholder="0"
                  value={tempHpVal}
                  onChange={e => setTempHpVal(e.target.value)}
                  style={{ width: '100%', padding: '8px 12px', fontSize: 18, fontFamily: 'DM Mono, monospace', fontWeight: 500, textAlign: 'center' }}
                />
              </div>

              {/* Apply condition */}
              <div style={{ marginBottom: 20 }}>
                <div style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text3)', marginBottom: 6 }}>
                  Apply Condition (optional)
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <select value={conditionId} onChange={e => setConditionId(e.target.value)} style={{ flex: 1 }}>
                    <option value="">— None —</option>
                    {CONDITIONS.map(c => (
                      <option key={c.id} value={c.id} disabled={conditionImmune.has(c.id)}>
                        {c.label}{conditionImmune.has(c.id) ? ' — immune' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                {conditionId && <div style={{ marginTop: 8 }}>
                  <ExpiryFields config={conditionExpiry} combatants={combatants} affectedId={selectedTarget.id} onChange={change => setConditionExpiry(prev => ({ ...prev, ...change }))} />
                  {conditionId === 'exhaustion' && <label className="field-label">Exhaustion level
                    <select value={conditionLevel} onChange={e => setConditionLevel(e.target.value)}>
                      {[1,2,3,4,5,6].map(n => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>}
                </div>}
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                {(selectedAction?.actionType === 'attack' || (isRecharge && selectedAction?.defenseType === 'attack')) && (
                  <button className="btn btn-ghost" onClick={handleMiss} style={{ flexShrink: 0 }}>
                    Miss
                  </button>
                )}
                <button
                  className="btn btn-accent btn-full"
                  onClick={handleApply}
                  disabled={(!!conditionId && !validExpiration(conditionExpiry, combatants, selectedTarget.id)) || (!isMonsterSpell && !isRecharge && !damageVal && !healVal && !tempHpVal && !conditionId)}
                >
                  {isMonsterSpell ? 'Cast & Apply' : isRecharge ? (rechargeUsed ? 'Apply · then next target' : 'Use & Apply') : 'Apply'}
                  {inMultiattack && maMade + 1 < maCount ? ` · next attack (${maMade + 2}/${maCount})` : ''}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Encounter Select ─────────────────────────────────────────────────────────

function EncounterSelectScreen({ encounters, onSelect }) {
  if (encounters.length === 0) {
    return (
      <div className="card">
        <div className="empty-state">
          <div className="empty-state-icon">⚔️</div>
          No encounters yet. Build one in the Encounter Builder tab first.
        </div>
      </div>
    );
  }
  return (
    <div>
      <div className="section-heading">Select an Encounter</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {encounters.map(enc => (
          <button key={enc.id}
            onClick={() => onSelect(enc)}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '14px 16px', borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border)', background: 'var(--surface)',
              cursor: 'pointer', textAlign: 'left', width: '100%',
              transition: 'background 0.1s',
            }}
            onMouseEnter={e => e.currentTarget.style.background = 'var(--surface2)'}
            onMouseLeave={e => e.currentTarget.style.background = 'var(--surface)'}
          >
            <div>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>{enc.name}</div>
              <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 2 }}>
                {enc.entries.filter(e => e.type === 'monster' && !e.monster?.isAlly).reduce((s, e) => s + (e.count || 1), 0)} monsters ·{' '}
                {enc.entries.filter(e => e.type === 'monster' && e.monster?.isAlly).reduce((s, e) => s + (e.count || 1), 0)} allies ·{' '}
                {enc.entries.filter(e => e.type === 'player').length} players
              </div>
            </div>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--text3)' }}>
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
        ))}
      </div>
    </div>
  );
}

// ─── Initiative Mode ──────────────────────────────────────────────────────────

function InitiativeModeScreen({ encounter, onConfirm, onBack }) {
  const modes = [
    { id: 'individual', label: 'Individual', desc: 'Each monster and ally rolls separately' },
    { id: 'group',      label: 'By Group',   desc: 'All of the same type share one roll' },
    { id: 'side',       label: 'By Side',    desc: 'Allies and enemies each share one roll; players enter their own totals' },
  ];
  return (
    <div style={{ maxWidth: 400 }}>
      <button className="btn btn-ghost btn-sm" style={{ marginBottom: 16 }} onClick={onBack}>← Back</button>
      <div className="section-heading">Initiative Mode — {encounter.name}</div>
      <div className="card">
        {modes.map((m, i) => (
          <button key={m.id} onClick={() => onConfirm(m.id)}
            style={{
              display: 'flex', alignItems: 'center', gap: 12,
              padding: '12px 14px', background: 'none', border: 'none',
              borderBottom: i < modes.length - 1 ? '1px solid var(--border)' : 'none',
              cursor: 'pointer', textAlign: 'left', width: '100%',
              transition: 'background 0.1s',
            }}
            onMouseEnter={e => e.currentTarget.style.background = 'var(--surface2)'}
            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
          >
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{m.label}</div>
              <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 2 }}>{m.desc}</div>
            </div>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--text3)', flexShrink: 0 }}>
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
        ))}
      </div>
    </div>
  );
}

// ─── Initiative Input ─────────────────────────────────────────────────────────

// Defined at module level (not inside InitiativeInputScreen) so the number
// input keeps focus while you type instead of remounting on every keystroke.
// `roll` is the d20 breakdown behind the current value ({ die, mod, group }),
// or null when the value was typed in by hand.
function CombatantInitRow({ c, value, roll, onChange, onRoll, isLast }) {
  const isNat20 = roll?.die === 20;
  const isNat1  = roll?.die === 1;
  const rollColor = isNat20 ? 'var(--green)' : isNat1 ? 'var(--accent)' : 'var(--text2)';

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px',
      borderBottom: !isLast ? '1px solid var(--border)' : 'none',
    }}>
      <div className={`combatant-dot ${c.type === 'player' ? 'dot-player' : 'dot-monster'}`}
        style={sideDotStyle(c)} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text)' }}>{c.name}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 10px', fontSize: 11, color: 'var(--text3)' }}>
          {!isPlayer(c) && c.initMod !== 0 && <span>mod {fmtMod(c.initMod)}</span>}
          {roll && (
            <span style={{ fontFamily: 'DM Mono, monospace', color: rollColor }}
              title={roll.group ? 'Shared group roll — uses the group\'s best modifier' : 'Individual roll'}>
              d20 <strong>{roll.die}</strong> {fmtMod(roll.mod)}
              {roll.group && <span style={{ color: 'var(--text3)' }}> (group)</span>}
              {isNat20 && ' · nat 20'}
              {isNat1 && ' · nat 1'}
            </span>
          )}
        </div>
      </div>
      {!isPlayer(c) && <button
        className="btn btn-ghost btn-sm"
        style={{ flexShrink: 0 }}
        onClick={onRoll}
        title={`Roll a d20 for ${c.name} and add their modifier (${fmtMod(c.initMod ?? 0)})`}
      >
        🎲 d20
      </button>}
      <InitInput value={value} onChange={onChange} manual={isPlayer(c)} />
    </div>
  );
}

// Header for one side (Players / Allies / Enemies) with its group-roll controls.
function SideHeader({ label, count, onRollGroup, onSetGroup }) {
  const [val, setVal] = useState('');

  function handleSet() {
    if (val === '') return;
    onSetGroup(val);
    setVal('');
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
      <span className="section-heading" style={{ margin: 0 }}>
        {label}
        <span style={{ marginLeft: 6, fontWeight: 400, textTransform: 'none', letterSpacing: 0, color: 'var(--text3)' }}>
          ({count})
        </span>
      </span>
      {onRollGroup && <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <InitInput
          value={val}
          onChange={setVal}
          style={{ width: 56, padding: '3px 6px', fontSize: 12 }}
        />
        <button
          className="btn btn-ghost btn-sm"
          disabled={val === ''}
          onClick={handleSet}
          title={`Give every ${label.toLowerCase().replace(/s$/, '')} this same initiative (for a group roll made at the table)`}
        >
          Set all
        </button>
        <button
          className="btn btn-ghost btn-sm"
          onClick={onRollGroup}
          title="One d20 plus the group's best initiative modifier — everyone in the group gets the same number"
        >
          🎲 Roll as Group
        </button>
      </div>}
    </div>
  );
}

function InitiativeInputScreen({ combatants, initiativeMode, onStart, onBack }) {
  const [inits, setInits] = useState(() => {
    const m = {};
    combatants.forEach(c => { m[c.id] = ''; });
    return m;
  });

  // d20 breakdown behind each value: { [id]: { die, mod, group } }.
  // Cleared for a combatant whenever their value is typed or set by hand.
  const [rolls, setRolls] = useState({});

  function clearRolls(ids) {
    setRolls(prev => {
      const next = { ...prev };
      ids.forEach(id => { delete next[id]; });
      return next;
    });
  }

  function setInit(id, val) {
    setInits(prev => ({ ...prev, [id]: val }));
    clearRolls([id]);
  }

  // Per-combatant roll: one d20 plus this combatant's own modifier.
  // Available in every mode, so anyone can re-roll on their own even after a
  // group or side roll.
  function rollOne(c) {
    if (isPlayer(c)) return;
    const r = rollInit(c.initMod);
    setInits(prev => ({ ...prev, [c.id]: String(r.total) }));
    setRolls(prev => ({ ...prev, [c.id]: { die: r.die, mod: r.mod, group: false } }));
  }

  function sideMembers(sideId) {
    return combatants.filter(c => sideOf(c) === sideId);
  }

  function rollSide(sideId) {
    if (sideId === 'player') return;
    const members = sideMembers(sideId);
    const r = rollGroupInit(members);
    if (r == null) return;
    const v = String(r.total);
    setInits(prev => {
      const next = { ...prev };
      members.forEach(c => { next[c.id] = v; });
      return next;
    });
    setRolls(prev => {
      const next = { ...prev };
      members.forEach(c => { next[c.id] = { die: r.die, mod: r.mod, group: true }; });
      return next;
    });
  }

  // Give every member of one side the same typed-in value (a roll made at the table).
  function setSide(sideId, raw) {
    const v = clampInit(raw);
    if (v === '') return;
    const members = sideMembers(sideId);
    setInits(prev => {
      const next = { ...prev };
      members.forEach(c => { next[c.id] = v; });
      return next;
    });
    clearRolls(members.map(c => c.id));
  }

  // Top-bar roll button; behaviour follows the mode picked on the previous screen.
  function rollAll() {
    const next = { ...inits };
    const nextRolls = { ...rolls };
    const monsters = combatants.filter(c => c.type === 'monster'); // enemies + allies

    if (initiativeMode === 'individual') {
      monsters.forEach(c => {
        const r = rollInit(c.initMod);
        next[c.id] = String(r.total);
        nextRolls[c.id] = { die: r.die, mod: r.mod, group: false };
      });
    } else if (initiativeMode === 'group') {
      // One roll per monster type, kept separate for allies vs. enemies.
      const rolled = {};
      monsters.forEach(c => {
        const key = `${sideOf(c)}:${c.groupKey ?? c.baseName}`;
        if (rolled[key] === undefined) rolled[key] = rollInit(c.initMod);
        const r = rolled[key];
        next[c.id] = String(r.total);
        nextRolls[c.id] = { die: r.die, mod: r.mod, group: true };
      });
    } else {
      // 'side': DM-controlled sides share rolls; players always enter totals.
      SIDES.filter(s => s.id !== 'player').forEach(s => {
        const members = sideMembers(s.id);
        const r = rollGroupInit(members);
        if (r == null) return;
        members.forEach(c => {
          next[c.id] = String(r.total);
          nextRolls[c.id] = { die: r.die, mod: r.mod, group: true };
        });
      });
    }
    setInits(next);
    setRolls(nextRolls);
  }

  const allSet = combatants.length > 0 && combatants.every(c => inits[c.id] !== '' && Number.isSafeInteger(Number(inits[c.id])) && (isPlayer(c) || Number(inits[c.id]) >= 1));

  function handleStart() {
    if (!allSet) return;
    // Ties go players → allies → enemies, which also keeps a group that rolled
    // together acting together.
    const sorted = combatants
      .map(c => ({ ...c, initiative: Number(inits[c.id]) }))
      .sort((a, b) =>
        (b.initiative - a.initiative) || (SIDE_RANK[sideOf(a)] - SIDE_RANK[sideOf(b)])
      );
    onStart(sorted);
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <button className="btn btn-ghost btn-sm" onClick={onBack}>← Back</button>
        <button className="btn btn-ghost btn-sm" onClick={rollAll}>
          {initiativeMode === 'side' ? '🎲 Roll Monster & Ally Groups' : '🎲 Roll Monster & Ally Initiatives'}
        </button>
      </div>

      {SIDES.map(s => {
        const members = combatants.filter(c => sideOf(c) === s.id);
        if (members.length === 0) return null;
        return (
          <div key={s.id} style={{ marginBottom: 16 }}>
            <SideHeader
              label={s.label}
              count={members.length}
              onRollGroup={s.id === 'player' ? null : () => rollSide(s.id)}
              onSetGroup={s.id === 'player' ? null : val => setSide(s.id, val)}
            />
            <div className="card">
              {members.map((c, i) => (
                <CombatantInitRow
                  key={c.id}
                  c={c}
                  value={inits[c.id]}
                  roll={rolls[c.id] ?? null}
                  onChange={val => setInit(c.id, val)}
                  onRoll={() => rollOne(c)}
                  isLast={i === members.length - 1}
                />
              ))}
            </div>
          </div>
        );
      })}

      <button
        className="btn btn-accent btn-full"
        style={{ opacity: allSet ? 1 : 0.5 }}
        onClick={handleStart}
        disabled={!allSet}
        title={!allSet ? 'Set all initiatives to continue' : ''}
      >
        ⚔️ Start Combat
      </button>
      {!allSet && (
        <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text3)' }}>
          All initiatives must be set before starting.
        </div>
      )}
    </div>
  );
}

// ─── Main CombatRunner ────────────────────────────────────────────────────────

export default function CombatRunner({
  encounters,
  setEncounters,
  players,
  monsters,
  setMonsters,
  // All combat state is lifted to App.jsx to persist across tab switches
  screen, setScreen,
  selectedEncounter, setSelectedEncounter,
  initiativeMode, setInitiativeMode,
  pendingCombatants, setPendingCombatants,
  combatants, setCombatants,
  round, setRound,
  turnIdx, setTurnIdx,
  log, setLog,
}) {
  const [actionModal, setActionModal] = useState(null);
  const [showLog, setShowLog] = useState(false);
  const [hideDefeated, setHideDefeated] = useState(false);
  const [defeatedOpen, setDefeatedOpen] = useState(false);
  const [jumpRequest, setJumpRequest] = useState(null);
  const headerRef = useRef(null);
  const rowRefs = useRef(new Map());

  function requestJump(id) {
    if (id) setJumpRequest({ id });
  }

  function inspectCombatant(id) {
    // Inspecting another creature does not change the active turn or log context.
    setCombatants(prev => expandCombatant(prev, id));
    if (hideDefeated && id !== combatants[turnIdx]?.id && isDefeated(combatants.find(c => c.id === id))) setDefeatedOpen(true);
    requestJump(id);
  }

  useLayoutEffect(() => {
    if (screen !== 'combat' || !jumpRequest) return;
    const row = rowRefs.current.get(jumpRequest.id);
    const header = headerRef.current;
    const scroller = header?.closest('.page-content');
    if (!row || !header || !scroller) return;
    const stickyOffset = Math.max(0, parseFloat(getComputedStyle(scroller).paddingTop)
      + (parseFloat(getComputedStyle(header).top) || 0));
    const top = scroller.scrollTop + row.getBoundingClientRect().top
      - scroller.getBoundingClientRect().top - stickyOffset - header.offsetHeight - 8;
    scroller.scrollTo({ top: Math.max(0, top),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [jumpRequest, screen]);
  const [conditionEditingId, setConditionEditingId] = useState(null);
  const [addMonsterOpen, setAddMonsterOpen] = useState(false);
  // Full-stat edit of a single instance, and the follow-up "push to library?" prompt
  const [editingCombatant, setEditingCombatant] = useState(null); // combatant object | null
  const [pushPrompt, setPushPrompt] = useState(null);             // { combatantId, sourceId, data } | null

  const dragIdx     = useRef(null);
  const dragOverIdx = useRef(null);
  const [dragOverId, setDragOverId] = useState(null);
  const [draggingId, setDraggingId] = useState(null);

  const context = turnContext(combatants[turnIdx], round);
  function addLog(msg, r = round, details = {}) {
    const event = { ...context, round: r, ...details, msg, id: Date.now() + Math.random() };
    setLog(prev => [event, ...prev]);
  }

  function handleSelectEncounter(enc) {
    setSelectedEncounter(enc);
    setPendingCombatants(buildCombatants(enc.entries, players));
    setScreen('mode');
  }

  function handleConfirmMode(mode) {
    setInitiativeMode(mode);
    setScreen('initiative');
  }

  function handleStartCombat(sortedCombatants) {
    setDefeatedOpen(false);
    setCombatants(expandCombatant(sortedCombatants, sortedCombatants[0]?.id));
    requestJump(sortedCombatants[0]?.id);
    setRound(1); setTurnIdx(0); setLog([]);
    addLog('⚔️  Combat started!', 1, { turnId: null, turnName: 'Combat' });
    if (sortedCombatants[0]) addLog(`${sortedCombatants[0].name}'s turn`, 1, turnContext(sortedCombatants[0], 1));
    setScreen('combat');
  }

  function endCombat() {
    if (!confirm('End combat and return to encounter select?')) return;
    setScreen('select');
    setSelectedEncounter(null);
    setJumpRequest(null);
    setCombatants([]);
    setRound(1); setTurnIdx(0); setLog([]);
  }

  function nextTurn() {
    const next = forwardTurn(combatants, turnIdx, round);
    if (!next) return;
    let list = combatants;
    for (const boundary of next.boundaries) {
      const result = expireAtBoundary(list, boundary);
      list = result.combatants;
      for (const { targetName, effect, context: expiredContext } of result.expired) {
        addLog(`${targetName}'s ${conditionLabel(effect)} expired`, expiredContext.round, expiredContext);
      }
    }
    setCombatants(list.map((c, i) => {
      let cleared = c.strategyOpen === undefined ? c : { ...c, strategyOpen: undefined };
      if (i === next.index && cleared.actsNextTurn) cleared = { ...cleared, actsNextTurn: false };
      return i === next.index ? startTurnRecharge({ ...cleared, expanded: true }) : endTurnRecharge(cleared);
    }));
    setTurnIdx(next.index);
    setRound(next.round);
    requestJump(list[next.index].id);
    const nextContext = turnContext(list[next.index], next.round);
    if (next.round !== round) addLog(`── Round ${next.round} begins ──`, next.round, nextContext);
    addLog(`${list[next.index].name}'s turn`, next.round, nextContext);
  }

  // Step back one turn, mirroring nextTurn: skips downed combatants and drops
  // back a round when wrapping past the top of the order. Never goes earlier
  // than the first turn of round 1.
  function prevTurn() {
    if (combatants.length === 0 || combatants.every(isDefeated)) return;
    let prev = turnIdx;
    let newRound = round;
    let safety = 0;
    do {
      prev -= 1;
      if (prev < 0) { prev = combatants.length - 1; newRound -= 1; }
      safety++;
    } while (isDefeated(combatants[prev]) && safety < combatants.length);
    if (newRound < 1) return;
    setCombatants(list => list.map((c, i) => {
      const cleared = c.strategyOpen === undefined ? c : { ...c, strategyOpen: undefined };
      return i === prev ? startTurnRecharge({ ...cleared, expanded: true }) : endTurnRecharge(cleared);
    }));
    setTurnIdx(prev);
    setRound(newRound);
    requestJump(combatants[prev].id);
    addLog(`↩ Back to ${combatants[prev].name}'s turn (effects are not rewound)`, newRound, turnContext(combatants[prev], newRound));
  }

  function updateCombatant(id, changes) {
    setCombatants(prev => prev.map(c => c.id === id ? { ...c, ...changes } : c));
  }

  // Kill button: drop a combatant straight to 0 HP (and clear temp HP). It then
  // uses the normal "dead" handling — greyed out, skipped by Next/Prev Turn and
  // left out of target lists. Healing it in the expanded panel brings it back.
  function killCombatant(id) {
    const c = combatants.find(x => x.id === id);
    if (!c || isPlayer(c) || isDefeated(c)) return;
    setCombatants(prev => prev.map(x => x.id === id ? { ...x, damage: x.maxHp, tempHp: 0, actsNextTurn: false } : x));
    addLog(`💀 ${c.name} was killed`, round);
  }

  function toggleCondition(id, condId, config) {
    const c = combatants.find(x => x.id === id);
    if (!c) return;
    const existing = c.conditions.find(x => x.id === condId);
    if (!config) {
      if (!existing) return;
      setCombatants(prev => prev.map(x => x.id === id ? { ...x, conditions: x.conditions.filter(e => e.id !== condId) } : x));
      addLog(`${c.name} lost ${conditionLabel(existing)}`);
      return;
    }
    const effect = {
      id: condId, label: config.label ?? EFFECT_DEFS.find(e => e.id === condId)?.label ?? condId,
      level: config.level, notes: config.notes ?? '',
      expiration: config.keepExpiration && existing ? existing.expiration : makeExpiration(config, id, context),
    };
    setCombatants(prev => prev.map(x => x.id === id ? {
      ...x, conditions: [...x.conditions.filter(e => e.id !== condId), effect],
    } : x));
    addLog(`${c.name} ${existing ? 'updated' : 'gained'} ${conditionLabel(effect)}${effect.expiration ? ` · ${expirationLabel(effect.expiration, combatants, id)}` : ''}`);
  }

  function healthEvent(target, kind, amount, info = {}) {
    const result = applyHealth(target, kind, amount);
    if (!result) return target;
    const verb = kind === 'damage' ? 'took' : kind === 'healing' ? 'recovered' : 'gained';
    const unit = kind === 'damage' ? 'damage' : kind === 'healing' ? 'HP' : 'temp HP';
    const suffix = isPlayer(target) ? ' (player tracks HP)' : ` → ${target.maxHp - result.after.damage} HP${result.after.tempHp ? ` + ${result.after.tempHp} temp HP` : ''}`;
    addLog(`${info.source ? info.source + ' → ' : ''}${target.name} ${verb} ${result.amount} ${unit}${suffix}`, round, {
      kind, amount: result.amount, requested: result.requested,
      targetId: target.id, targetName: target.name,
      before: result.before, after: result.after, maxHp: target.maxHp,
      undoable: !!info.undoable,
    });
    return result.combatant;
  }

  function recordHealth(id, kind, amount) {
    const c = combatants.find(x => x.id === id);
    if (!c || !wholePositive(amount)) return;
    const updated = healthEvent(c, kind, amount, { undoable: true });
    if (!isPlayer(c)) setCombatants(prev => prev.map(x => x.id === id ? { ...x, damage: updated.damage, tempHp: updated.tempHp } : x));
  }

  function correctDamageTaken(id, damage) {
    const c = combatants.find(x => x.id === id);
    if (!c || isPlayer(c) || damage === c.damage) return;
    updateCombatant(id, { damage });
    addLog(`${c.name}'s HP corrected to ${c.maxHp - damage}`, round, { kind: 'correction', targetId: id });
  }

  const latestHealth = log.find(e => ['damage', 'healing', 'temp', 'correction'].includes(e.kind));
  const undoTarget = combatants.find(c => c.id === latestHealth?.targetId);
  const undoAvailable = canUndoHealth(latestHealth, undoTarget, context);
  function undoHealth() {
    if (!undoAvailable) return;
    if (latestHealth.before) updateCombatant(undoTarget.id, latestHealth.before);
    setLog(prev => prev.filter(e => e.id !== latestHealth.id));
    addLog(`↩ Corrected ${undoTarget.name}'s last ${latestHealth.kind} entry`);
  }

  function toggleSlot(id, level) {
    setCombatants(prev => prev.map(c => {
      if (c.id !== id) return c;
      const used  = c.usedSlots?.[level] || 0;
      const total = c.spellSlots?.[level] || 0;
      const newUsed = used < total ? used + 1 : 0;
      addLog(`${c.name} ${newUsed > used ? 'expended' : 'recovered'} a level ${level} slot`, round);
      return { ...c, usedSlots: { ...c.usedSlots, [level]: newUsed } };
    }));
  }

  // Set how many uses of an X/Day spell a monster has spent (pip clicks).
  function setSpellUses(id, spellId, newUsed) {
    const c  = combatants.find(x => x.id === id);
    const sp = c?.spells?.find(x => x.id === spellId);
    if (!c || !sp || !isLimitedSpell(sp)) return;
    const used = c.usedSpells?.[spellId] ?? 0;
    const next = Math.max(0, Math.min(sp.usesPerDay, newUsed));
    if (next === used) return;
    setCombatants(prev => prev.map(x =>
      x.id === id ? { ...x, usedSpells: { ...(x.usedSpells ?? {}), [spellId]: next } } : x
    ));
    const left = sp.usesPerDay - next;
    addLog(next > used
      ? `${c.name} used ${sp.name} (${left}/${sp.usesPerDay} left)`
      : `${c.name} regained a use of ${sp.name} (${left}/${sp.usesPerDay} left)`, round);
  }

  // Casting from the action picker: spend one use of an X/Day spell and log it.
  function spendSpell(id, spellId, targetName) {
    const c  = combatants.find(x => x.id === id);
    const sp = c?.spells?.find(x => x.id === spellId);
    if (!c || !sp) return;
    const arrow = targetName ? ` → ${targetName}` : '';
    if (!isLimitedSpell(sp)) {
      // At Will: nothing to spend. Log a targetless cast; damage is logged on apply.
      if (!targetName) addLog(`${c.name} casts ${sp.name}`, round);
      return;
    }
    const used = c.usedSpells?.[spellId] ?? 0;
    const next = Math.min(sp.usesPerDay, used + 1);
    setCombatants(prev => prev.map(x =>
      x.id === id ? { ...x, usedSpells: { ...(x.usedSpells ?? {}), [spellId]: next } } : x
    ));
    addLog(`${c.name} casts ${sp.name}${arrow} (${sp.usesPerDay - next}/${sp.usesPerDay} left)`, round);
  }

  // ── Recharge abilities ─────────────────────────────────────────────────────

  // Using a recharge ability from the action picker marks it spent.
  function spendRecharge(id, abilityId, targetName) {
    const c  = combatants.find(x => x.id === id);
    const ab = rechargeAbilitiesOf(c).find(a => a.id === abilityId);
    if (!c || !ab) return;
    setCombatants(prev => prev.map(x =>
      x.id === id ? { ...x, rechargeSpent: { ...(x.rechargeSpent ?? {}), [abilityId]: true } } : x
    ));
    addLog(`⚡ ${c.name} uses ${ab.name}${targetName ? ` → ${targetName}` : ''} — spent (${rechargeLabel(ab)})`, round);
  }

  // Start-of-turn roll. `result` is a d6 roll (number), or 'yes' / 'no' for a
  // roll made at the table.
  function resolveRecharge(id, abilityId, result) {
    const c  = combatants.find(x => x.id === id);
    const ab = rechargeAbilitiesOf(c).find(a => a.id === abilityId);
    if (!c || !ab) return;
    const manual  = typeof result !== 'number';
    const success = manual ? result === 'yes' : rechargeSucceeds(ab, result);
    setCombatants(prev => prev.map(x => {
      if (x.id !== id) return x;
      const spent = { ...(x.rechargeSpent ?? {}) };
      if (success) delete spent[abilityId];
      return {
        ...x,
        rechargeSpent: spent,
        rechargePending: (x.rechargePending ?? []).filter(p => p !== abilityId),
        rechargeRolls: { ...(x.rechargeRolls ?? {}), [abilityId]: { roll: manual ? null : result, success } },
      };
    }));
    addLog(manual
      ? `🎲 ${c.name}'s ${ab.name} ${success ? 'recharged' : 'did not recharge'} (table roll)`
      : `🎲 ${c.name} rolled ${result} for ${ab.name} (${rechargeLabel(ab)}) — ${success ? 'recharged!' : 'still spent'}`, round);
  }

  function rollAllRecharge(id) {
    const c = combatants.find(x => x.id === id);
    for (const abilityId of c?.rechargePending ?? []) resolveRecharge(id, abilityId, rollD6());
  }

  // Manual Ready / Spent toggle in the expanded panel.
  function setRechargeReady(id, abilityId, ready) {
    const c  = combatants.find(x => x.id === id);
    const ab = rechargeAbilitiesOf(c).find(a => a.id === abilityId);
    if (!c || !ab) return;
    setCombatants(prev => prev.map(x => {
      if (x.id !== id) return x;
      const spent = { ...(x.rechargeSpent ?? {}) };
      if (ready) delete spent[abilityId]; else spent[abilityId] = true;
      return {
        ...x,
        rechargeSpent: spent,
        rechargePending: ready ? (x.rechargePending ?? []).filter(p => p !== abilityId) : (x.rechargePending ?? []),
      };
    }));
    addLog(`${c.name}'s ${ab.name} marked ${ready ? 'ready' : 'spent'}`, round);
  }

  function toggleExpanded(id) {
    setCombatants(prev => prev.map(c => c.id === id ? { ...c, expanded: !c.expanded } : c));
  }

  // Strategy strip: open by default on the active turn; a manual toggle wins until the turn changes.
  function toggleStrategy(id, currentlyOpen) {
    setCombatants(prev => prev.map(c => c.id === id ? { ...c, strategyOpen: !currentlyOpen } : c));
  }

  // Log a reminder the moment a monster crosses its Retreat or When Wounded threshold.
  // The first pass after mounting (e.g. returning from another tab mid-combat) only
  // records what's already crossed, so reminders aren't logged twice.
  const crossedRef = useRef(new Set());
  const crossedReady = useRef(false);
  useEffect(() => {
    if (screen !== 'combat') { crossedRef.current = new Set(); crossedReady.current = true; return; }
    const silent = !crossedReady.current;
    crossedReady.current = true;
    const now = new Set();
    for (const c of combatants) {
      if (c.type !== 'monster' || !c.strategy) continue;
      const t = strategyTriggers(c.strategy, c.maxHp - c.damage, c.maxHp);
      const s = c.strategy;
      if (t.wounded) {
        const key = `${c.id}:wounded`;
        now.add(key);
        if (!silent && !crossedRef.current.has(key)) {
          addLog(`⚠️ ${c.name} is wounded${s.woundedNote ? ` — ${s.woundedNote}` : ''}`, round);
        }
      }
      if (t.retreat) {
        const key = `${c.id}:retreat`;
        now.add(key);
        if (!silent && !crossedRef.current.has(key)) {
          addLog(`🏃 ${c.name} hits its retreat threshold${s.retreatNote ? ` — ${s.retreatNote}` : ''}`, round);
        }
      }
    }
    crossedRef.current = now;
  }, [combatants, screen, round]);

  // ── Library sync / per-instance edit / push ────────────────────────────────

  // Pull the current library version into every non-diverged monster instance.
  function syncFromLibrary() {
    const affected = combatants.filter(
      c => c.type === 'monster' && !c.diverged && monsters.some(m => m.id === c.sourceId)
    );
    if (affected.length === 0) {
      addLog('🔄 Sync: no instances to update (all are diverged or unlinked).', round);
      return;
    }
    setCombatants(prev => prev.map(c => {
      if (c.type !== 'monster' || c.diverged) return c;
      const lib = monsters.find(m => m.id === c.sourceId);
      return lib ? applyTemplateToCombatant(c, lib) : c;
    }));
    addLog(`🔄 Synced ${affected.length} instance${affected.length !== 1 ? 's' : ''} from the library.`, round);
  }

  // Open the full-stat editor for one instance.
  function openEditCombatant(c) {
    setEditingCombatant(c);
  }

  // MonsterForm save: apply edits to this instance, then ask whether to push.
  function saveCombatantEdit(data) {
    if (!editingCombatant) return;
    const target = editingCombatant;
    setCombatants(prev => prev.map(c => c.id === target.id ? applyTemplateToCombatant(c, data) : c));
    setEditingCombatant(null);
    setPushPrompt({
      combatantId: target.id,
      sourceId: data.id ?? target.sourceId,
      data,
    });
  }

  // Push the edited stats to the library, the encounter snapshot, and all
  // non-diverged instances of the same monster.
  function confirmPush() {
    if (!pushPrompt) return;
    const { sourceId, data, combatantId } = pushPrompt;
    const libEntry = { ...data, id: sourceId, isDefault: false };

    // 1. Library: overwrite in place (defaults included), or add if missing.
    setMonsters(prev => {
      const exists = prev.some(m => m.id === sourceId);
      return exists
        ? prev.map(m => m.id === sourceId ? libEntry : m)
        : [...prev, libEntry];
    });

    // 2. Encounter snapshot for the encounter being run.
    if (setEncounters && selectedEncounter?.id) {
      setEncounters(prev => prev.map(enc =>
        enc.id !== selectedEncounter.id ? enc : {
          ...enc,
          entries: enc.entries.map(e =>
            (e.type === 'monster' && e.sourceId === sourceId)
              ? { ...e, name: libEntry.name, monster: JSON.parse(JSON.stringify(libEntry)) }
              : e
          ),
        }
      ));
    }

    // 3. Live instances: edited one + all non-diverged siblings.
    setCombatants(prev => prev.map(c =>
      (c.type === 'monster' && c.sourceId === sourceId && (!c.diverged || c.id === combatantId))
        ? applyTemplateToCombatant(c, libEntry)
        : c
    ));

    addLog(`📚 Pushed "${libEntry.name}" to the library and synced its instances.`, round);
    setPushPrompt(null);
  }

  // Keep the edit on this instance only; flag it so future syncs skip it.
  function declinePush() {
    if (!pushPrompt) return;
    const { combatantId } = pushPrompt;
    setCombatants(prev => prev.map(c => c.id === combatantId ? { ...c, diverged: true } : c));
    const edited = combatants.find(c => c.id === combatantId);
    addLog(`✏️ ${edited?.name ?? 'Instance'} edited for this combat only (won't sync).`, round);
    setPushPrompt(null);
  }

  // ── Add Monster During Combat ──────────────────────────────────────────────

  function addMonsterToCombat(rawTemplate, initiative) {
    const monsterTemplate = normalizeMonster(rawTemplate);
    const maxHp = monsterTemplate.hp ?? 10;

    // Number the new monster if one with the same base name already exists
    const sameBase = combatants.filter(
      c => c.baseName === monsterTemplate.name || c.name === monsterTemplate.name
    );
    const name = sameBase.length > 0
      ? `${monsterTemplate.name} ${sameBase.length + 1}`
      : monsterTemplate.name;

    const newCombatant = {
      id: `mid-combat-${Date.now()}`,
      sourceId: monsterTemplate.id,
      groupKey: monsterTemplate.id,
      type: 'monster',
      isAlly: !!monsterTemplate.isAlly,
      name,
      baseName: monsterTemplate.name,
      maxHp,
      damage: 0,
      tempHp: 0,
      ac: monsterTemplate.ac ?? 10,
      speed: monsterTemplate.speed ?? 30,
      initiative,
      initMod: dexMod(monsterTemplate.abilities),
      conditions: [],
      spellSlots: null,
      usedSlots: {},
      spellcasting: monsterTemplate.spellcasting ?? null,
      usedSpells: {},
      rechargeSpent: {},
      rechargePending: [],
      rechargeRolls: {},
      attacks: monsterTemplate.attacks ?? [],
      spells: monsterTemplate.spells ?? [],
      notes: monsterTemplate.notes ?? '',
      strategy: monsterTemplate.strategy ?? null,
      instanceStrategy: '',
      abilities: monsterTemplate.abilities ?? null,
      expanded: false,
      cr: monsterTemplate.cr,
      diverged: false,
      template: JSON.parse(JSON.stringify(monsterTemplate)),
      actsNextTurn: true,
    };

    setCombatants(prev => {
      const next = [...prev];

      // Find where this initiative score belongs in sorted order
      let insertAt = next.length;
      for (let i = 0; i < next.length; i++) {
        if ((next[i].initiative ?? 0) < initiative) {
          insertAt = i;
          break;
        }
      }

      // Never insert at or before the current turn — always act next turn
      if (insertAt <= turnIdx) {
        insertAt = turnIdx + 1;
      }

      next.splice(insertAt, 0, newCombatant);
      return next;
    });

    addLog(`🐉 ${name} entered combat (initiative ${initiative})`, round);
    setAddMonsterOpen(false);
  }

  // The original action picker uses the same event path as quick HP controls.
  function onApplyAction(targetId, damage, heal, tempHp, action, attacker, conditionId, conditionConfig) {
    const target = combatants.find(c => c.id === targetId);
    if (!target) return;
    let updated = target;
    const source = `${attacker.name} [${action?.name ?? 'Action'}]`;
    for (const [kind, amount] of [['damage', damage], ['healing', heal], ['temp', tempHp]]) {
      if (wholePositive(amount)) updated = healthEvent(updated, kind, amount, { source });
    }
    if (!isPlayer(target)) setCombatants(prev => prev.map(c => c.id === targetId ? { ...c, damage: updated.damage, tempHp: updated.tempHp } : c));
    if (conditionId && (!target.conditions.some(e => e.id === conditionId) || conditionId === 'exhaustion')) {
      toggleCondition(targetId, conditionId, conditionConfig ?? DEFAULT_EXPIRATION);
    }
  }

  // ── Drag ──────────────────────────────────────────────────────────────────

  function onHandleDragStart(e, idx) {
    dragIdx.current = idx;
    setDraggingId(combatants[idx].id);
    e.dataTransfer.effectAllowed = 'move';
    e.stopPropagation();
  }

  function onRowDragOver(e, idx) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    dragOverIdx.current = idx;
    setDragOverId(combatants[idx].id);
  }

  function onRowDragLeave() { setDragOverId(null); }
  function onDragEnd()      { dragIdx.current = null; setDraggingId(null); setDragOverId(null); }

  function onRowDrop(e, idx) {
    e.preventDefault();
    const from = dragIdx.current;
    if (from === null || from === idx) return;
    const next = [...combatants];
    const activeId = combatants[turnIdx]?.id;
    const [moved] = next.splice(from, 1);
    if (!moved) return;
    next.splice(idx, 0, moved);
    setCombatants(next);
    setTurnIdx(next.findIndex(c => c.id === activeId));
    dragIdx.current = null; setDraggingId(null); setDragOverId(null);
  }

  // ── Screens ────────────────────────────────────────────────────────────────

  if (screen === 'select')     return <EncounterSelectScreen encounters={encounters} onSelect={handleSelectEncounter} />;
  if (screen === 'mode')       return <InitiativeModeScreen encounter={selectedEncounter} onConfirm={handleConfirmMode} onBack={() => setScreen('select')} />;
  if (screen === 'initiative') return <InitiativeInputScreen combatants={pendingCombatants} initiativeMode={initiativeMode} onStart={handleStartCombat} onBack={() => setScreen('mode')} />;

  // ── Combat screen ──────────────────────────────────────────────────────────

  const activeCombatant = combatants[turnIdx];
  // Going back is possible unless this is the first living combatant's turn in round 1.
  const canGoBack = combatants.some(c => !isDefeated(c)) && (round > 1 || combatants.slice(0, turnIdx).some(c => !isDefeated(c)));
  const conditionTarget = combatants.find(c => c.id === conditionEditingId);
  const healthTotals = currentTurnHealthTotals(log, context);
  const displayRows = combatantDisplayRows(combatants, turnIdx, hideDefeated);
  const defeatedCount = displayRows.filter(row => row.inDefeatedSection).length;

  function collapseOthers() {
    if (!activeCombatant) return;
    setCombatants(prev => prev.map(c => ({
      ...c, expanded: c.id === activeCombatant.id,
      // Keep the active creature's Strategy untouched; collapse other open panels.
      ...(c.id !== activeCombatant.id ? { strategyOpen: false } : {}),
    })));
    requestJump(activeCombatant.id);
  }

  return (
    <div className="combat-runner">

      {conditionTarget && <Modal title={`${conditionTarget.name} — Conditions`} onClose={() => setConditionEditingId(null)}>
        <ConditionToggleGrid c={conditionTarget} combatants={combatants} onToggle={toggleCondition} />
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
          <button className="btn btn-accent" onClick={() => setConditionEditingId(null)}>Done</button>
        </div>
      </Modal>}

      {/* Action modal */}
      {actionModal && (
        <ActionModal
          attacker={actionModal}
          combatants={combatants}
          onApply={onApplyAction}
          onSpendSpell={spendSpell}
          onSpendRecharge={spendRecharge}
          onLog={msg => addLog(msg, round)}
          onClose={() => setActionModal(null)}
        />
      )}

      {/* Add Monster modal */}
      {addMonsterOpen && (
        <AddMonsterModal
          monsters={monsters ?? []}
          onAdd={addMonsterToCombat}
          onClose={() => setAddMonsterOpen(false)}
        />
      )}

      {/* Edit a single instance — full stat form */}
      {editingCombatant && (
        <Modal title={`Edit ${editingCombatant.name}`} onClose={() => setEditingCombatant(null)} wide>
          <MonsterForm
            initial={combatantToMonster(editingCombatant)}
            onSave={saveCombatantEdit}
            onClose={() => setEditingCombatant(null)}
          />
        </Modal>
      )}

      {/* Push-to-library prompt (shown after an instance edit is saved) */}
      {pushPrompt && (
        <Modal title="Push changes to the library?" onClose={declinePush}>
          <p style={{ fontSize: 13, color: 'var(--text2)', lineHeight: 1.6, marginBottom: 18 }}>
            Save <strong style={{ color: 'var(--text)' }}>{pushPrompt.data.name}</strong> to the Monster Library?
            This updates the library template and applies the new stats to every other instance of this monster
            in the current combat — current HP, conditions, and initiative are preserved. Choose
            “Just this instance” to keep the change here only; it will be marked <em>Edited</em> and skipped by Sync.
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
            <button className="btn btn-ghost" onClick={declinePush}>Just this instance</button>
            <button className="btn btn-accent" onClick={confirmPush}>Push to library &amp; sync</button>
          </div>
        </Modal>
      )}

      {/* Sticky full-width initiative and combat controls */}
      <div className="combat-sticky-header" ref={headerRef}>
        <div className="combat-header">
          <div className="combat-round">
            <span className="combat-round-label">Round</span>
            <span className="combat-round-num">{round}</span>
          </div>
          <button type="button" className="combat-active-label combat-active-jump"
            onClick={() => activeCombatant && inspectCombatant(activeCombatant.id)}
            disabled={!activeCombatant} title="Return to the active combatant">
            <span className="combat-active-title">Active Turn</span>
            <span className="combat-active-name">{activeCombatant?.name ?? '—'}{isDefeated(activeCombatant) ? ' (defeated)' : ''}</span>
          </button>
          <div className="combat-turn-controls">
            <button className="btn btn-ghost" onClick={prevTurn} disabled={!canGoBack}
              title={canGoBack ? 'Go back to the previous turn' : 'Already at the first turn of combat'}>
              ← Prev Turn
            </button>
            <button className="btn btn-accent" onClick={nextTurn} disabled={!combatants.some(c => !isDefeated(c))}>Next Turn →</button>
          </div>
          <div className="combat-secondary-controls">
            <button className="btn btn-ghost btn-sm" disabled={!undoAvailable} onClick={undoHealth} title="Undo the most recent quick damage or healing entry on this turn">Undo HP</button>
            <button className="btn btn-ghost btn-sm" aria-expanded={showLog} aria-controls="combat-log-panel" onClick={() => setShowLog(v => !v)}>{showLog ? 'Hide Log' : 'Show Log'}</button>
            <button className="btn btn-ghost btn-sm" onClick={syncFromLibrary}
              title="Pull the latest library stats into all non-edited instances (preserves current HP & conditions)">🔄 Sync</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setAddMonsterOpen(true)}>+ Monster</button>
            <button className="btn btn-ghost btn-sm" style={{ color: 'var(--accent)' }} onClick={endCombat}>End Combat</button>
          </div>
        </div>
        <InitiativeCarousel combatants={combatants} turnIdx={turnIdx} round={round}
          selectedId={jumpRequest?.id} onInspect={inspectCombatant} />
        <div className="combat-list-controls">
          <button type="button" className="btn btn-ghost btn-sm" onClick={collapseOthers} disabled={!activeCombatant}>Collapse Others</button>
          <button type="button" className="btn btn-ghost btn-sm" aria-pressed={hideDefeated}
            onClick={() => { setHideDefeated(v => !v); setDefeatedOpen(false); }}>{hideDefeated ? 'Show all in turn order' : 'Hide Defeated'}</button>
        </div>
      </div>

      <div className={showLog ? 'combat-body with-log' : 'combat-body'}>
      <div className="combatant-list">

        {/* Presentation only: indices still refer to the real initiative order. */}
        <div>
          {displayRows.map(({ c, idx, inDefeatedSection }, displayIdx) => {
            const player = isPlayer(c);
            const currentHp = player ? null : c.maxHp - c.damage;
            const status    = player ? null : hpStatus(currentHp, c.maxHp);
            const hpPct     = c.maxHp > 0 ? currentHp / c.maxHp : 0;
            const isActive  = idx === turnIdx;
            const isDead    = isDefeated(c);
            const showStrategy = c.type === 'monster'
              && (hasStrategy(c.strategy) || !!(c.instanceStrategy && c.instanceStrategy.trim()));
            const triggers  = c.type === 'monster'
              ? strategyTriggers(c.strategy, currentHp, c.maxHp)
              : { retreat: false, wounded: false };
            const strategyOpen = c.strategyOpen ?? (isActive && !isDead);
            const rechargeList = rechargeAbilitiesOf(c);

            return (
              <Fragment key={c.id}>
              {inDefeatedSection && !displayRows[displayIdx - 1]?.inDefeatedSection && (
                <button type="button" className="combat-defeated-toggle" aria-expanded={defeatedOpen} onClick={() => setDefeatedOpen(v => !v)}>
                  {defeatedOpen ? '▾' : '▸'} Defeated ({defeatedCount})
                </button>
              )}
              <div
                key="combatant"
                hidden={inDefeatedSection && !defeatedOpen}
                ref={node => { if (node) rowRefs.current.set(c.id, node); else rowRefs.current.delete(c.id); }}
                className={[
                  'combatant-row',
                  jumpRequest?.id === c.id && !isActive ? 'inspected-row' : '',
                  isActive ? 'active-turn' : '',
                  isDead   ? 'dead' : '',
                  draggingId === c.id ? 'dragging' : '',
                  dragOverId === c.id && draggingId !== c.id ? 'drag-over' : '',
                ].filter(Boolean).join(' ')}
                onDragOver={inDefeatedSection ? undefined : e => onRowDragOver(e, idx)}
                onDragLeave={onRowDragLeave}
                onDrop={inDefeatedSection ? undefined : e => onRowDrop(e, idx)}
              >
                <div className="combatant-row-main">

                  {/* Drag handle */}
                  <div
                    className="drag-handle"
                    title={inDefeatedSection ? 'Show all in turn order to reorder defeated creatures' : 'Drag to reorder'}
                    draggable={!inDefeatedSection}
                    onDragStart={inDefeatedSection ? undefined : e => onHandleDragStart(e, idx)}
                    onDragEnd={onDragEnd}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                      <circle cx="9"  cy="5"  r="1.5" /><circle cx="15" cy="5"  r="1.5" />
                      <circle cx="9"  cy="12" r="1.5" /><circle cx="15" cy="12" r="1.5" />
                      <circle cx="9"  cy="19" r="1.5" /><circle cx="15" cy="19" r="1.5" />
                    </svg>
                  </div>

                  <div className="combatant-init" title="Initiative">{c.initiative ?? '—'}</div>
                  <div className={`combatant-dot ${c.type === 'player' ? 'dot-player' : 'dot-monster'}`}
                    style={sideDotStyle(c)} />

                  <div className="combatant-name-col">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <div className="combatant-name">{c.name}</div>
                      {c.isAlly && (
                        <span className="tag tag-green" style={{ fontSize: 9 }}>Ally</span>
                      )}
                      <TriggerChips triggers={triggers} />
                      {rechargeList.map(ab => {
                        const spent = !!c.rechargeSpent?.[ab.id];
                        return (
                          <span key={ab.id} className={`recharge-chip ${spent ? 'spent' : 'ready'}`}
                            title={`${ab.name || 'Unnamed Ability'} (${rechargeLabel(ab)}) — ${spent ? 'spent, roll to recharge at the start of its turn' : 'ready to use'}`}>
                            {spent ? `${ab.name || 'Ability'} · spent` : `⚡ ${ab.name || 'Ability'}`}
                          </span>
                        );
                      })}
                      {c.actsNextTurn && (
                        <span style={{
                          fontSize: 10, fontWeight: 600, letterSpacing: '0.04em',
                          padding: '1px 7px', borderRadius: 99,
                          background: '#f97316', color: '#fff',
                          whiteSpace: 'nowrap', lineHeight: 1.7,
                        }}>
                          Acts next turn
                        </span>
                      )}
                      {c.diverged && (
                        <span title="Edited for this combat only — Sync and pushes won't overwrite it"
                          style={{
                            fontSize: 10, fontWeight: 600, letterSpacing: '0.04em',
                            padding: '1px 7px', borderRadius: 99,
                            background: 'var(--amber-bg, #fef3c7)', color: 'var(--amber-text, #92400e)',
                            whiteSpace: 'nowrap', lineHeight: 1.7,
                          }}>
                          Edited
                        </span>
                      )}
                    </div>
                    {c.conditions.length > 0 && (
                      <div className="combatant-conditions">
                        {c.conditions.map(cond => <ConditionChip key={cond.id} condition={cond} combatants={combatants} affectedId={c.id} onRemove={id => toggleCondition(c.id, id, null)} />)}
                      </div>
                    )}
                    {!player && <div className="hp-bar-track" style={{ marginTop: 4 }}>
                      <div className="hp-bar-fill"
                        style={{ width: `${Math.max(0, hpPct) * 100}%`, background: hpBarColor(status) }} />
                    </div>}
                  </div>

                  <div className="combatant-stats">
                    {!player && <div className="combatant-stat">
                      <span className="combatant-stat-label">HP</span>
                      <span className={`combatant-stat-value ${hpStatusClass(status)}`}>
                        {currentHp}
                        {status === 'bloody'   && ' 🩸'}
                        {status === 'critical' && ' ☠'}
                      </span>
                      <span className="combatant-stat-sub">/ {c.maxHp}</span>
                    </div>}
                    <div className="combatant-stat">
                      <span className="combatant-stat-label">AC</span>
                      <span className="combatant-stat-value">{c.ac === '' ? '—' : c.ac ?? '—'}</span>
                    </div>
                    {player ? <div className="combatant-stat" title="Passive Perception">
                      <span className="combatant-stat-label">PP</span>
                      <span className="combatant-stat-value">{c.passivePerception === '' ? '—' : c.passivePerception ?? '—'}</span>
                    </div> : <div
                      className="combatant-stat"
                      title={c.type === 'monster' && hasOtherSpeeds(c.template)
                        ? speedText({ speed: c.speed, speeds: c.template.speeds })
                        : undefined}
                    >
                      <span className="combatant-stat-label">Speed</span>
                      <span className="combatant-stat-value">{c.speed}</span>
                      <span className="combatant-stat-sub">ft</span>
                    </div>}
                  </div>

                  {/* Action button */}
                  {!player && <div style={{ borderLeft: '1px solid var(--border)', paddingLeft: 8, paddingRight: 4, display: 'flex', alignItems: 'center' }}>
                    <button
                      className="btn btn-ghost btn-sm"
                      style={{ fontSize: 11, fontWeight: 500, color: 'var(--text2)' }}
                      disabled={isDead}
                      onClick={() => setActionModal(c)}
                      title="Use an action or attack"
                    >
                      Action
                    </button>
                    <button
                      className="btn btn-ghost btn-sm"
                      style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.04em', marginLeft: 4, color: isDead ? 'var(--text3)' : 'var(--accent)' }}
                      disabled={isDead}
                      onClick={() => killCombatant(c.id)}
                      title={isDead ? 'Already down' : 'Kill — drop to 0 HP and remove from the turn order (heal to revive)'}
                    >
                      Kill
                    </button>
                  </div>}

                  {c.type === 'monster' && (
                    <div style={{ display: 'flex', alignItems: 'center', paddingLeft: 4 }}>
                      <button className="btn-icon" title="Edit full stats for this monster"
                        onClick={() => openEditCombatant(c)} style={{ flexShrink: 0 }}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                        </svg>
                      </button>
                    </div>
                  )}

                  <div className="combatant-chevron" onClick={() => toggleExpanded(c.id)}
                    title={c.expanded ? 'Collapse' : 'Expand'}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                      strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
                      style={{ transform: c.expanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}>
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </div>
                </div>

                <QuickHP c={c} totals={healthTotals.get(c.id)} onHealth={recordHealth} onOpenConditions={() => setConditionEditingId(c.id)} />

                {isActive && !isDead && (
                  <RechargeReminder
                    c={c}
                    onResolve={(abilityId, result) => resolveRecharge(c.id, abilityId, result)}
                    onRollAll={() => rollAllRecharge(c.id)}
                  />
                )}

                {showStrategy && (
                  <CombatStrategy
                    c={c}
                    open={strategyOpen}
                    onToggle={() => toggleStrategy(c.id, strategyOpen)}
                    triggers={triggers}
                    onChangeInstance={val => updateCombatant(c.id, { instanceStrategy: val })}
                  />
                )}

                {c.expanded && (
                  <CombatantExpand c={c} onUpdate={updateCombatant} onCorrect={correctDamageTaken}
                    onToggleSlot={toggleSlot}
                    onSetSpellUses={setSpellUses} onSetRechargeReady={setRechargeReady} />
                )}
              </div>
              </Fragment>
            );
          })}
        </div>
      </div>

      {/* Keep the full event log available without permanently reserving space. */}
      <aside className="combat-log-panel" id="combat-log-panel" hidden={!showLog}>
        <div className="combat-log">
          <div className="combat-log-header">Combat Log</div>
          <div className="combat-log-entries">
            {log.length === 0 && (
              <div style={{ padding: '12px', color: 'var(--text3)', fontSize: 12, fontFamily: 'DM Mono, monospace' }}>
                No events yet.
              </div>
            )}
            {groupCombatLog(log).map(group => (
              <div className="log-turn" key={group.key}>
                <div className="log-turn-heading"><span className="log-entry-round">R{group.round}</span> {group.turnName === 'Combat' ? 'Combat' : `${group.turnName}'s turn`}</div>
                {group.totals.length > 0 && <div className="log-turn-totals">
                  {group.totals.map((total, i) => <div key={i}>
                    {total.name}: {total.damage > 0 && <span style={{ color: 'var(--accent)' }}>{total.damage} damage</span>}
                    {total.damage > 0 && total.healing > 0 ? ' · ' : ''}
                    {total.healing > 0 && <span style={{ color: 'var(--green)' }}>{total.healing} healed</span>}
                    {!total.damage && !total.healing && '0 HP restored'}
                  </div>)}
                </div>}
                {group.events.map(entry => <div className="log-entry" key={entry.id}>{entry.msg}</div>)}
              </div>
            ))}
          </div>
        </div>
      </aside>
      </div>
    </div>
  );
}
