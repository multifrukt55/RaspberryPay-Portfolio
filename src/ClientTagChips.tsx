import type { ClientTag } from './types/client-tag'

export const tagPalette = [
  'blue', 'violet', 'orange', 'green', 'pink', 'teal',
  'amber', 'rose', 'plum', 'sage', 'sand', 'slate',
]

export const tagColor = (tag: ClientTag) => {
  if (tag.color_key && tagPalette.includes(tag.color_key)) return tag.color_key
  const hash = [...tag.name.toLocaleLowerCase('ru-RU')]
    .reduce((value, character) => ((value * 31) + character.charCodeAt(0)) >>> 0, 0)
  return tagPalette[hash % tagPalette.length]
}

function ClientTagChips({ tags, limit, removable = false, onRemove }: {
  tags: ClientTag[]
  limit?: number
  removable?: boolean
  onRemove?: (id: string) => void
}) {
  const shown = limit ? tags.slice(0, limit) : tags
  const remaining = tags.length - shown.length
  if (tags.length === 0) return null

  return (
    <div className="client-tag-chips">
      {shown.map((tag) => (
        <span className={`client-tag-chip tag-${tagColor(tag)}`} key={tag.id}>
          {tag.name}
          {removable && <button type="button" aria-label={`Удалить тег ${tag.name}`} onClick={(event) => { event.stopPropagation(); onRemove?.(tag.id) }}>×</button>}
        </span>
      ))}
      {remaining > 0 && <span className="client-tag-more">+{remaining}</span>}
    </div>
  )
}

export default ClientTagChips
