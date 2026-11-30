import { useRef, useLayoutEffect } from 'react'
import { BULLET_LINE } from '../utils/helpers'

// A textarea that understands bullet lines.
//  • The "• Bullet" button toggles bullets on the current line (or every selected line).
//  • Typing "* " or "- " at the start of a line turns it into "• ".
//  • Enter on a bullet line starts a new bullet; Enter on an empty bullet ends the list.
//  • Tab / Shift+Tab on a bullet line indents / outdents it.
const MARK = '• '

function lineBounds(text, pos) {
  const start = text.lastIndexOf('\n', pos - 1) + 1
  let end = text.indexOf('\n', pos)
  if (end === -1) end = text.length
  return { start, end }
}

export default function BulletTextarea({ value, onChange, rows = 6, placeholder, compact = false, autoFocus = false }) {
  const ref = useRef(null)
  const pendingSel = useRef(null)
  const text = value ?? ''

  // Restore the caret after a programmatic edit.
  useLayoutEffect(() => {
    if (pendingSel.current && ref.current) {
      const [s, e] = pendingSel.current
      ref.current.setSelectionRange(s, e)
      pendingSel.current = null
    }
  })

  function commit(next, selStart, selEnd = selStart) {
    pendingSel.current = [selStart, selEnd]
    onChange(next)
  }

  function toggleBullets() {
    const el = ref.current
    if (!el) return
    const selStart = el.selectionStart
    const selEnd = el.selectionEnd
    const blockStart = lineBounds(text, selStart).start
    const blockEnd = lineBounds(text, Math.max(selStart, selEnd - (selEnd > selStart && text[selEnd - 1] === '\n' ? 1 : 0))).end
    const lines = text.slice(blockStart, blockEnd).split('\n')
    const allBulleted = lines.every(l => BULLET_LINE.test(l) || !l.trim())
      && lines.some(l => BULLET_LINE.test(l))

    const nextLines = lines.map(l => {
      if (allBulleted) {
        const m = l.match(BULLET_LINE)
        return m ? m[1] + m[3] : l
      }
      if (BULLET_LINE.test(l)) return l
      if (!l.trim() && lines.length > 1) return l
      const indent = l.match(/^\s*/)[0]
      return indent + MARK + l.slice(indent.length)
    })
    const replaced = nextLines.join('\n')
    const next = text.slice(0, blockStart) + replaced + text.slice(blockEnd)
    const delta = replaced.length - (blockEnd - blockStart)
    if (selStart === selEnd) {
      // Keep the caret on the same line, at the end of what was there.
      const lineDelta = nextLines[0].length - lines[0].length
      commit(next, Math.max(blockStart, selStart + lineDelta))
    } else {
      commit(next, blockStart, blockEnd + delta)
    }
    el.focus()
  }

  function handleKeyDown(e) {
    const el = e.currentTarget
    const pos = el.selectionStart
    if (pos !== el.selectionEnd) return
    const { start, end } = lineBounds(text, pos)
    const line = text.slice(start, end)
    const m = line.match(BULLET_LINE)

    // "* " or "- " at the start of a line → "• "
    if (e.key === ' ') {
      const before = text.slice(start, pos)
      const mm = before.match(/^(\s*)[*-]$/)
      if (mm) {
        e.preventDefault()
        const next = text.slice(0, start) + mm[1] + MARK + text.slice(pos)
        commit(next, start + mm[1].length + MARK.length)
      }
      return
    }

    if (!m) return

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (!m[3].trim()) {
        // Empty bullet: end the list (clear the marker)
        const next = text.slice(0, start) + text.slice(end)
        commit(next, start)
      } else {
        const insert = '\n' + m[1] + MARK
        const next = text.slice(0, pos) + insert + text.slice(pos)
        commit(next, pos + insert.length)
      }
      return
    }

    if (e.key === 'Tab') {
      e.preventDefault()
      if (e.shiftKey) {
        const remove = Math.min(2, m[1].length)
        if (remove === 0) return
        const next = text.slice(0, start) + line.slice(remove) + text.slice(end)
        commit(next, Math.max(start, pos - remove))
      } else {
        const next = text.slice(0, start) + '  ' + line + text.slice(end)
        commit(next, pos + 2)
      }
    }
  }

  return (
    <div className="bullet-textarea">
      <div className="bullet-toolbar">
        <button
          type="button"
          className="bullet-btn"
          onMouseDown={e => e.preventDefault()}
          onClick={toggleBullets}
          title="Toggle bullets on the current or selected lines"
        >
          • Bullet
        </button>
        {!compact && (
          <span className="bullet-hint">
            Tip: start a line with <code>*</code> or <code>-</code> and a space. Tab indents.
          </span>
        )}
      </div>
      <textarea
        ref={ref}
        rows={rows}
        value={text}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onChange={e => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        style={compact ? { minHeight: 52, fontSize: 13 } : undefined}
      />
    </div>
  )
}
