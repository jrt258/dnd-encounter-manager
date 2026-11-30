import { parseBulletText } from '../utils/helpers'

// Read-only display for notes/strategy text: bullet lines (*, -, •) render as a list.
export default function FormattedText({ text, fontSize = 12, color = 'var(--text2)' }) {
  if (!text || !String(text).trim()) return null
  const blocks = parseBulletText(text)
  // Drop leading/trailing blank lines
  while (blocks.length && blocks[0].type === 'blank') blocks.shift()
  while (blocks.length && blocks[blocks.length - 1].type === 'blank') blocks.pop()

  return (
    <div className="fmt-text" style={{ fontSize, color }}>
      {blocks.map((b, i) => {
        if (b.type === 'blank') return <div key={i} className="fmt-gap" />
        if (b.type === 'bullet') {
          return (
            <div key={i} className="fmt-bullet" style={{ paddingLeft: 14 + b.level * 16 }}>
              <span className="fmt-dot" style={{ left: b.level * 16 }}>{b.level > 0 ? '◦' : '•'}</span>
              {b.text}
            </div>
          )
        }
        return <div key={i} className="fmt-line">{b.text}</div>
      })}
    </div>
  )
}
