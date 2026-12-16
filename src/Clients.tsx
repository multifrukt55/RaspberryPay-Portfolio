import { useEffect, useMemo, useRef, useState } from 'react'
import { useAppIdentity } from './AppIdentity'
import ClientTagChips, { tagColor, tagPalette } from './ClientTagChips'
import PageHeader, { BackButton } from './PageHeader'
import { formatMoney, formatOperationDate, formatWeight, getNetWeight, roundMoney, roundWeight } from './lib/operation-display'
import { formatPhoneDisplay, formatPhoneInput, normalizePhone, phoneHref } from './lib/phone'
import { supabase } from './lib/supabase'
import {
  clientContainerDebtsRepository,
  type ClientContainerDebt,
} from './repositories/client-container-debts.repository'
import {
  clientMoneyDebtsRepository,
  type ClientMoneyDebt,
} from './repositories/client-money-debts.repository'
import {
  ClientHasRelatedDataError,
  clientsRepository,
} from './repositories/clients.repository'
import { containerTypesRepository } from './repositories/container-types.repository'
import { clientTagsRepository } from './repositories/client-tags.repository'
import { locationsRepository } from './repositories/locations.repository'
import type { Client } from './types/client'
import { mapClientTags, type ClientTag } from './types/client-tag'
import type { ContainerType } from './types/container'
import type { Location } from './types/location'

type ClientsProps = {
  selectionMode: boolean
  initialClientId?: string | null
  initialCreateName?: string | null
  initialClientBackToList?: boolean
  onBack: () => void
  onSelect: (client: Client) => void
  onClientCreated?: (client: Client) => void | Promise<void>
  onClientUpdated: (client: Client) => void
  onClientDeleted: (id: string) => void
  onOpenOperation: (operationId: string, clientId: string, returnToClientList: boolean) => void
  onTagsChanged: () => void | Promise<void>
  onTopLevelChange?: (isTopLevel: boolean) => void
}

type ClientOperationRow = {
  id: string
  type: 'Purchase' | 'Sale'
  created_at: string
  operation_items: Array<{
    price: number
    product: { name: string } | null
    measurements: Array<{
      gross_weight: number
      container_count: number
      custom_container_weight: number | null
      container_type: { weight: number } | null
      additional_tares: Array<{
        container_count: number
        custom_container_weight: number | null
        container_type: { weight: number } | null
      }>
    }>
  }>
}

type ClientFormDraft = {
  name: string
  phone: string
  location: string
  notes: string
  tagIds: string[]
}

const friendlyError = (error: unknown, fallback: string) => {
  console.error(error)
  return fallback
}

const russianPlural = (count: number, forms: [string, string, string]) => {
  const lastTwo = count % 100
  if (lastTwo >= 11 && lastTwo <= 14) return forms[2]
  const last = count % 10
  if (last === 1) return forms[0]
  if (last >= 2 && last <= 4) return forms[1]
  return forms[2]
}

const formatClientActionCount = (count: number, action: 'delete' | 'hide') => {
  const clientWord = russianPlural(count, ['клиент', 'клиента', 'клиентов'])
  const actionText = action === 'delete'
    ? russianPlural(count, ['будет удален', 'будут удалены', 'будут удалены'])
    : russianPlural(count, ['будет скрыт из списка', 'будут скрыты из списка', 'будут скрыты из списка'])
  return `${count} ${clientWord} ${actionText}.`
}

function TagSelector({ tags, selectedIds, onToggle, onClose, onTagsChanged, onTagDeleted, title = 'Добавить тег', onReset, onApply }: {
  tags: ClientTag[]
  selectedIds: string[]
  onToggle: (tag: ClientTag) => void
  onClose: () => void
  onTagsChanged: () => void | Promise<void>
  onTagDeleted?: (id: string) => void
  title?: string
  onReset?: () => void
  onApply?: () => void
}) {
  const [query, setQuery] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [deletingTag, setDeletingTag] = useState<ClientTag | null>(null)
  const [colorTagId, setColorTagId] = useState<string | null>(null)
  const [draggingTagId, setDraggingTagId] = useState<string | null>(null)
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const touchDragId = useRef<string | null>(null)
  const suppressTagClick = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const normalizedQuery = query.trim().toLocaleLowerCase('ru-RU')
  const matchingTags = tags.filter((tag) => !tag.archived && tag.name.toLocaleLowerCase('ru-RU').includes(normalizedQuery))
  const exactTagExists = tags.some((tag) => tag.name.trim().toLocaleLowerCase('ru-RU') === normalizedQuery)

  useEffect(() => {
    if (!renamingId && !deletingTag && !colorTagId) return
    const cancelTransientState = (event: PointerEvent) => {
      const target = event.target as HTMLElement
      const rowId = target.closest<HTMLElement>('[data-tag-id]')?.dataset.tagId
      const activeId = renamingId ?? deletingTag?.id ?? colorTagId
      if (rowId === activeId && target.closest('[data-tag-transient]')) return
      setRenamingId(null)
      setDeletingTag(null)
      setColorTagId(null)
    }
    document.addEventListener('pointerdown', cancelTransientState)
    return () => document.removeEventListener('pointerdown', cancelTransientState)
  }, [colorTagId, deletingTag, renamingId])

  const beginRename = (tag: ClientTag) => {
    setDeletingTag(null)
    setColorTagId(null)
    setRenamingId(tag.id)
    setRenameValue(tag.name)
  }

  const beginDelete = (tag: ClientTag) => {
    setError(null)
    setRenamingId(null)
    setColorTagId(null)
    setDeletingTag(tag)
  }

  const createTag = async () => {
    if (!query.trim()) return
    try {
      const tag = await clientTagsRepository.createOrGet(query)
      setError(null)
      await onTagsChanged()
      onToggle(tag)
      setQuery('')
    } catch (requestError) {
      setError(friendlyError(requestError, 'Не удалось создать тег'))
    }
  }

  const renameTag = async (id: string) => {
    setError(null)
    try {
      await clientTagsRepository.rename(id, renameValue)
      setError(null)
      setRenamingId(null)
      await onTagsChanged()
    } catch (requestError) {
      setError(requestError instanceof Error && requestError.message === 'TAG_NAME_CONFLICT'
        ? 'Тег с таким именем уже существует'
        : friendlyError(requestError, 'Не удалось переименовать тег'))
    }
  }

  const deleteTag = async () => {
    if (!deletingTag) return
    try {
      await clientTagsRepository.delete(deletingTag.id)
      setError(null)
      onTagDeleted?.(deletingTag.id)
      setDeletingTag(null)
      await onTagsChanged()
    } catch (requestError) {
      setError(friendlyError(requestError, 'Не удалось удалить тег'))
    }
  }

  const moveTag = async (tagId: string, targetId: string) => {
    const index = tags.findIndex((item) => item.id === tagId)
    const target = tags.findIndex((item) => item.id === targetId)
    if (index < 0 || target < 0 || index === target) return
    const next = [...tags]
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    try {
      setError(null)
      await clientTagsRepository.reorder(next)
      await onTagsChanged()
    } catch (requestError) {
      setError(friendlyError(requestError, 'Не удалось изменить порядок тегов'))
    }
  }

  const setTagColor = async (tag: ClientTag, color: string) => {
    try {
      setError(null)
      await clientTagsRepository.setColor(tag.id, color)
      setColorTagId(null)
      await onTagsChanged()
    } catch (requestError) {
      setError(friendlyError(requestError, 'Не удалось изменить цвет тега'))
    }
  }

  const startTouchDrag = (event: React.PointerEvent<HTMLDivElement>, tagId: string) => {
    if (event.pointerType === 'mouse' || renamingId || deletingTag || colorTagId || (event.target as HTMLElement).closest('button, input')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    longPressTimer.current = setTimeout(() => {
      touchDragId.current = tagId
      suppressTagClick.current = true
      setDraggingTagId(tagId)
    }, 350)
  }

  const finishTouchDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current)
    const sourceId = touchDragId.current
    const targetId = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-tag-id]')?.dataset.tagId
    if (sourceId && targetId) void moveTag(sourceId, targetId)
    touchDragId.current = null
    setDraggingTagId(null)
  }

  return (
    <div className="history-sheet-backdrop" onClick={onClose}>
      <section className="history-sheet compact-filter-sheet" role="dialog" aria-modal="true" aria-labelledby="tag-selector-title" onClick={(event) => event.stopPropagation()}>
        <h2 id="tag-selector-title">{title}</h2>
        <label className="tag-search-label">Поиск или новый тег<input autoFocus value={query} onChange={(event) => { setQuery(event.target.value); setError(null) }} /></label>
        {normalizedQuery && !exactTagExists && <button type="button" className="create-tag-action" onClick={() => void createTag()}>{`Создать тег «${query.trim()}»`}</button>}
        <div className="tag-selector-list">
          {matchingTags.map((tag) => (
            <div
              className={`tag-selector-row${selectedIds.includes(tag.id) ? ' selected' : ''}${draggingTagId === tag.id ? ' dragging' : ''}`}
              draggable={!renamingId && !deletingTag && !colorTagId && !normalizedQuery}
              data-tag-id={tag.id}
              key={tag.id}
              onClick={(event) => {
                if ((event.target as HTMLElement).closest('button, input')) return
                if (suppressTagClick.current) { suppressTagClick.current = false; return }
                if (renamingId === tag.id || deletingTag?.id === tag.id || colorTagId === tag.id) return
                setError(null)
                onToggle(tag)
              }}
              onDragStart={() => setDraggingTagId(tag.id)}
              onDragEnd={() => setDraggingTagId(null)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={() => { if (draggingTagId) void moveTag(draggingTagId, tag.id); setDraggingTagId(null) }}
              onPointerDown={(event) => startTouchDrag(event, tag.id)}
              onPointerUp={finishTouchDrag}
              onPointerCancel={finishTouchDrag}
            >
              <button type="button" className={`tag-color-trigger tag-${tagColor(tag)}`} data-tag-transient aria-label={`Цвет тега ${tag.name}`} onClick={() => { setError(null); setRenamingId(null); setDeletingTag(null); setColorTagId(colorTagId === tag.id ? null : tag.id) }} />
              {renamingId === tag.id ? (
                <><input autoFocus className="tag-inline-input" data-tag-transient aria-label={`Новое имя тега ${tag.name}`} value={renameValue} onChange={(event) => setRenameValue(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') setRenamingId(null); if (event.key === 'Enter') void renameTag(tag.id) }} /><span className="tag-selected-slot" aria-hidden="true" /><button type="button" className="tag-row-action tag-confirm-action" data-tag-transient aria-label={`Сохранить тег ${tag.name}`} onClick={() => void renameTag(tag.id)}>✓</button><button type="button" className="tag-row-action" data-tag-transient aria-label={`Отменить переименование тега ${tag.name}`} onClick={() => setRenamingId(null)}>✕</button></>
              ) : deletingTag?.id === tag.id ? (
                <><span className="tag-selector-name">{tag.name}</span><span className="tag-selected-slot" aria-hidden="true">{selectedIds.includes(tag.id) ? '✓' : ''}</span><button type="button" className="tag-row-action tag-confirm-action" data-tag-transient aria-label={`Подтвердить удаление тега ${tag.name}`} onClick={() => void deleteTag()}>✓</button><button type="button" className="tag-row-action" data-tag-transient aria-label={`Отменить удаление тега ${tag.name}`} onClick={() => setDeletingTag(null)}>✕</button></>
              ) : (
                <><span className="tag-selector-name">{tag.name}</span><span className="tag-selected-slot" aria-hidden="true">{selectedIds.includes(tag.id) ? '✓' : ''}</span><button type="button" className="tag-row-action tag-edit-button" aria-label={`Переименовать тег ${tag.name}`} onClick={() => beginRename(tag)}>✎</button><button type="button" className="tag-row-action tag-delete-button" aria-label={`Удалить тег ${tag.name}`} onClick={() => beginDelete(tag)}>🗑</button></>
              )}
              {colorTagId === tag.id && <div className="tag-color-options" data-tag-transient>{tagPalette.map((color) => <button type="button" className={`tag-color-dot tag-${color}`} data-tag-transient aria-label={`Цвет ${color}`} key={color} onClick={() => void setTagColor(tag, color)} />)}</div>}
            </div>
          ))}
        </div>
        {error && <p role="alert">{error}</p>}
        {onApply ? <><button type="button" className="filter-reset-action" disabled={selectedIds.length === 0} onClick={onReset}>Сбросить</button><div className="history-sheet-actions sticky-sheet-actions"><button type="button" onClick={onApply}>Готово</button><button type="button" onClick={onClose}>Отмена</button></div></> : <button type="button" onClick={onClose}>Закрыть</button>}
      </section>
    </div>
  )
}

function LocationSelector({ locations, onSelect, onClose, onLocationsChanged }: {
  locations: Location[]
  onSelect: (location: Location) => void
  onClose: () => void
  onLocationsChanged: () => void
}) {
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string | null>(null)
  const normalized = query.trim().toLocaleLowerCase('ru-RU')
  const matches = locations.filter((location) => location.name.toLocaleLowerCase('ru-RU').includes(normalized))
  const exact = locations.some((location) => location.name.trim().toLocaleLowerCase('ru-RU') === normalized)
  const create = async () => {
    if (!query.trim()) return
    try {
      const location = await locationsRepository.createOrGet(query)
      setError(null)
      setQuery('')
      onLocationsChanged()
      onSelect(location)
    } catch (requestError) {
      setError(friendlyError(requestError, 'Не удалось создать населенный пункт'))
    }
  }
  return <div className="history-sheet-backdrop" onClick={onClose}><section className="history-sheet compact-filter-sheet" role="dialog" aria-modal="true" aria-labelledby="location-selector-title" onClick={(event) => event.stopPropagation()}><h2 id="location-selector-title">Населенный пункт</h2><input autoFocus aria-label="Поиск населенного пункта" value={query} onChange={(event) => { setQuery(event.target.value); setError(null) }} /><button type="button" disabled={!normalized || exact} onClick={() => void create()}>{normalized && !exact ? `Создать «${query.trim()}»` : 'Создать населенный пункт'}</button><div className="location-options">{matches.map((location) => <button type="button" key={location.id} onClick={() => onSelect(location)}>{location.name}</button>)}</div>{error && <p role="alert">{error}</p>}<button type="button" onClick={onClose}>Закрыть</button></section></div>
}

function LocationFilterSheet({ locations, selected, onSelectedChange, onLocationCreated, onClose, onApply }: {
  locations: Location[]
  selected: Set<string>
  onSelectedChange: (selected: Set<string>) => void
  onLocationCreated: (location: Location) => void
  onClose: () => void
  onApply: () => void
}) {
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const normalized = name.trim().toLocaleLowerCase('ru-RU')
  const exact = locations.some((location) => location.name.trim().toLocaleLowerCase('ru-RU') === normalized)
  const matches = locations.filter((location) => location.name.toLocaleLowerCase('ru-RU').includes(normalized))
  const create = async () => {
    if (!name.trim()) return
    try {
      const location = await locationsRepository.createOrGet(name)
      setName('')
      setError(null)
      onLocationCreated(location)
      onSelectedChange(new Set(selected).add(location.name.trim().toLocaleLowerCase('ru-RU')))
    } catch (requestError) {
      setError(friendlyError(requestError, 'Не удалось создать населенный пункт'))
    }
  }
  return <div className="filter-sheet-backdrop" onClick={onClose}><section className="filter-sheet location-filter-sheet" role="dialog" aria-modal="true" aria-labelledby="location-filter-title" onClick={(event) => event.stopPropagation()}><h2 id="location-filter-title">Города</h2><input autoFocus aria-label="Поиск или новый населенный пункт" placeholder="Поиск или новый населенный пункт" value={name} onChange={(event) => { setName(event.target.value); setError(null) }} />{normalized && !exact && <button type="button" className="location-create-action" onClick={() => void create()}>{`+ Создать «${name.trim()}»`}</button>}{error && <p role="alert">{error}</p>}<div className="tag-filter-options location-filter-options">{matches.map((location) => { const key = location.name.trim().toLocaleLowerCase('ru-RU'); return <button type="button" className={selected.has(key) ? 'selected' : ''} key={location.id} onClick={() => { const next = new Set(selected); if (next.has(key)) next.delete(key); else next.add(key); onSelectedChange(next) }}>{location.name}{selected.has(key) && <span>✓</span>}</button> })}</div>{selected.size > 0 && <button type="button" className="filter-reset-action" onClick={() => onSelectedChange(new Set())}>Сбросить</button>}<div className="history-sheet-actions sticky-sheet-actions"><button type="button" onClick={onApply}>Готово</button><button type="button" onClick={onClose}>Отмена</button></div></section></div>
}

function ClientForm({
  client,
  clients,
  draft,
  tags,
  tagsByClientId,
  locations,
  initialTagIds,
  onCancel,
  onOpenExisting,
  onSaved,
  onTagsChanged,
  onLocationsChanged,
}: {
  client: Client | null
  clients: Client[]
  draft: ClientFormDraft | null
  tags: ClientTag[]
  tagsByClientId: Record<string, ClientTag[]>
  locations: Location[]
  initialTagIds: string[]
  onCancel: () => void
  onOpenExisting: (client: Client, draft: ClientFormDraft) => void
  onSaved: (client: Client) => void | Promise<void>
  onTagsChanged: () => void
  onLocationsChanged: () => void
}) {
  const [name, setName] = useState(draft?.name ?? client?.name ?? '')
  const [phone, setPhone] = useState(draft?.phone ?? (client?.phone ? formatPhoneInput(client.phone) : '+375'))
  const [location, setLocation] = useState(draft?.location ?? client?.location ?? '')
  const [notes, setNotes] = useState(draft?.notes ?? client?.notes ?? '')
  const [selectedTagIds, setSelectedTagIds] = useState(draft?.tagIds ?? initialTagIds)
  const [tagSelectorOpen, setTagSelectorOpen] = useState(false)
  const [locationSelectorOpen, setLocationSelectorOpen] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [duplicateMatches, setDuplicateMatches] = useState<Client[] | null>(null)
  const [persistedClient, setPersistedClient] = useState<Client | null>(client)

  const normalizedText = (value: string | null) => (value ?? '').trim().toLocaleLowerCase('ru-RU')
  const normalizedPhoneInput = (value: string | null) => value?.trim() === '+375' ? '' : normalizePhone(value ?? '')

  const persist = async () => {
    if (!name.trim() || isSaving) return
    setIsSaving(true)
    setError(null)

    try {
      const wasNewClient = !persistedClient
      const input = {
        name: name.trim(),
        phone: phone.trim() && phone.trim() !== '+375' ? phone.trim() : null,
        location: location.trim() || null,
        notes: notes.trim() || null,
      }
      const clientChanged = !persistedClient
        || input.name !== persistedClient.name
        || normalizePhone(input.phone ?? '') !== normalizePhone(persistedClient.phone ?? '')
        || input.location !== persistedClient.location
        || input.notes !== persistedClient.notes
      if (input.location && (!persistedClient || input.location !== persistedClient.location)) {
        await locationsRepository.createOrGet(input.location)
      }
      const saved = persistedClient && !clientChanged
        ? persistedClient
        : persistedClient
          ? await clientsRepository.update(persistedClient.id, input)
          : await clientsRepository.create(input)
      setPersistedClient(saved)
      const currentTagIds = new Set(initialTagIds)
      const tagsChanged = selectedTagIds.length !== currentTagIds.size
        || selectedTagIds.some((id) => !currentTagIds.has(id))
      if ((wasNewClient && selectedTagIds.length > 0) || (!wasNewClient && tagsChanged)) {
        try {
          await clientTagsRepository.setForClient(saved.id, selectedTagIds)
        } catch (tagError) {
          setError(wasNewClient ? 'Клиент создан, но не удалось сохранить теги' : 'Не удалось сохранить теги клиента')
          console.error(tagError)
          return
        }
      }
      await onSaved(saved)
    } catch (requestError) {
      setError(requestError instanceof Error && requestError.message === 'OPERATION_LINK_FAILED'
        ? 'Клиент создан, но не удалось связать операцию'
        : friendlyError(requestError, 'Не удалось сохранить клиента'))
    } finally {
      setIsSaving(false)
    }
  }

  const save = async () => {
    if (!name.trim() || isSaving) return

    const identityChanged = !persistedClient
      || normalizedText(name) !== normalizedText(persistedClient.name)
      || normalizedPhoneInput(phone) !== normalizedPhoneInput(persistedClient.phone)
      || normalizedText(location) !== normalizedText(persistedClient.location)

    if (identityChanged) {
      const candidatePhone = normalizedPhoneInput(phone)
      const matches = candidatePhone ? clients
        .filter((candidate) => !candidate.archived && candidate.id !== persistedClient?.id)
        .filter((candidate) => normalizePhone(candidate.phone ?? '') === candidatePhone)
        : []

      if (matches.length > 0) {
        setDuplicateMatches(matches)
        return
      }
    }

    await persist()
  }

  const selectedTags = selectedTagIds
    .map((id) => tags.find((tag) => tag.id === id))
    .filter((tag): tag is ClientTag => Boolean(tag))
  return (
    <main className="clients-page">
      <PageHeader className="clients-header client-form-header" title={client ? 'Изменить клиента' : 'Новый клиент'} onBack={onCancel} />
      <form className="client-form" onSubmit={(event) => { event.preventDefault(); void save() }}>
        <label>Имя *<input value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label>
          Телефон
          <input
            type="tel"
            inputMode="tel"
            value={phone}
            placeholder="+375 XX XXX-XX-XX"
            onChange={(event) => setPhone(formatPhoneInput(event.target.value))}
          />
        </label>
        <label>Населенный пункт<button type="button" className="location-field-button" onClick={() => setLocationSelectorOpen(true)}>{location || 'Выбрать или создать'}</button></label>
        <label>Заметка<textarea value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
        <div className="client-tags-field">
          <span>Теги</span>
          <ClientTagChips tags={selectedTags} removable onRemove={(id) => setSelectedTagIds((current) => current.filter((tagId) => tagId !== id))} />
          <button type="button" className="add-client-tag-button" onClick={() => setTagSelectorOpen(true)}>+ Добавить тег</button>
        </div>
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={isSaving || !name.trim()}>
          {isSaving ? 'Сохранение...' : 'Сохранить'}
        </button>
      </form>
      {tagSelectorOpen && (
        <TagSelector tags={tags} selectedIds={selectedTagIds} onToggle={(tag) => setSelectedTagIds((current) => current.includes(tag.id) ? current.filter((id) => id !== tag.id) : [...current, tag.id])} onClose={() => setTagSelectorOpen(false)} onTagsChanged={onTagsChanged} onTagDeleted={(id) => setSelectedTagIds((current) => current.filter((tagId) => tagId !== id))} />
      )}
      {locationSelectorOpen && <LocationSelector locations={locations} onSelect={(selectedLocation) => { setLocation(selectedLocation.name); setLocationSelectorOpen(false) }} onClose={() => setLocationSelectorOpen(false)} onLocationsChanged={onLocationsChanged} />}
      {duplicateMatches && (
        <div className="history-sheet-backdrop" onClick={() => setDuplicateMatches(null)}>
          <section
            className="history-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="duplicate-client-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="duplicate-client-title">Похожий клиент уже есть</h2>
            <div className="duplicate-client-list">
              {duplicateMatches.map((match) => (
                <article className="duplicate-client-match" key={match.id}>
                  <div>
                    <strong>{match.name}</strong>
                    {match.phone && <span>{formatPhoneDisplay(match.phone)}</span>}
                    {match.location && <span>{match.location}</span>}
                    {match.notes?.trim() && <span className="client-note-preview">{match.notes.trim()}</span>}
                    <ClientTagChips tags={tagsByClientId[match.id] ?? []} limit={3} />
                  </div>
                  <button
                    type="button"
                    aria-label={`Открыть клиента ${match.name}${match.phone ? ` ${formatPhoneDisplay(match.phone)}` : ''}`}
                    onClick={() => onOpenExisting(match, { name, phone, location, notes, tagIds: selectedTagIds })}
                  >
                    Открыть клиента
                  </button>
                </article>
              ))}
            </div>
            <div className="history-sheet-actions">
              <button type="button" onClick={() => setDuplicateMatches(null)}>Отмена</button>
              <button type="button" onClick={() => { setDuplicateMatches(null); void persist() }}>Всё равно создать</button>
            </div>
          </section>
        </div>
      )}
    </main>
  )
}

function ClientCard({
  client,
  tags,
  allTags,
  locations,
  selectionMode,
  backLabel,
  onBack,
  onSelect,
  onEdit,
  onVisibilityChanged,
  onClientChanged,
  onTagsChanged,
  onLocationsChanged,
  onDeleted,
  onOpenOperation,
}: {
  client: Client
  tags: ClientTag[]
  allTags: ClientTag[]
  locations: Location[]
  selectionMode: boolean
  backLabel: string
  onBack: () => void
  onSelect: () => void
  onEdit: () => void
  onVisibilityChanged: (client: Client) => void
  onClientChanged: (client: Client) => void
  onTagsChanged: () => void | Promise<void>
  onLocationsChanged: () => void
  onDeleted: () => void
  onOpenOperation: (operationId: string, clientId: string) => void
}) {
  const { currency } = useAppIdentity()
  const [menuOpen, setMenuOpen] = useState(false)
  const [containerTypes, setContainerTypes] = useState<ContainerType[]>([])
  const [moneyDebts, setMoneyDebts] = useState<ClientMoneyDebt[]>([])
  const [containerDebts, setContainerDebts] = useState<ClientContainerDebt[]>([])
  const [operations, setOperations] = useState<ClientOperationRow[]>([])
  const [moneyEditor, setMoneyEditor] = useState<ClientMoneyDebt | null | undefined>()
  const [moneySide, setMoneySide] = useState<'me' | 'client'>('client')
  const [moneyAmount, setMoneyAmount] = useState('')
  const [moneyComment, setMoneyComment] = useState('')
  const [containerEditor, setContainerEditor] = useState<ClientContainerDebt | null | undefined>()
  const [containerTypeId, setContainerTypeId] = useState('')
  const [containerSide, setContainerSide] = useState<'return' | 'receive'>('return')
  const [containerQuantity, setContainerQuantity] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [relatedDataLoaded, setRelatedDataLoaded] = useState(false)
  const [confirmation, setConfirmation] = useState<'delete' | 'hide' | null>(null)
  const [isChangingVisibility, setIsChangingVisibility] = useState(false)
  const [deleteBecameUnsafe, setDeleteBecameUnsafe] = useState(false)
  const [inlineField, setInlineField] = useState<'name' | 'phone' | 'location' | 'notes' | null>(null)
  const [inlineValue, setInlineValue] = useState('')
  const [isInlineSaving, setIsInlineSaving] = useState(false)
  const [copyToast, setCopyToast] = useState(false)
  const [tagSelectorOpen, setTagSelectorOpen] = useState(false)
  const [pendingTagIds, setPendingTagIds] = useState<string[] | null>(null)
  const [locationSelectorOpen, setLocationSelectorOpen] = useState(false)
  const [debtMenu, setDebtMenu] = useState<{ kind: 'money' | 'container'; id: string } | null>(null)
  const emptyPhoneTapAt = useRef(0)
  const inlineEditorRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!copyToast) return
    const timeoutId = window.setTimeout(() => setCopyToast(false), 1400)
    return () => window.clearTimeout(timeoutId)
  }, [copyToast])

  useEffect(() => setPendingTagIds(null), [tags])

  useEffect(() => {
    if (!inlineField || inlineField === 'location') return
    const cancelOnOutsideTap = (event: PointerEvent) => {
      if (!isInlineSaving && !inlineEditorRef.current?.contains(event.target as Node)) setInlineField(null)
    }
    document.addEventListener('pointerdown', cancelOnOutsideTap)
    return () => document.removeEventListener('pointerdown', cancelOnOutsideTap)
  }, [inlineField, isInlineSaving])

  useEffect(() => {
    if (!debtMenu) return
    const closeOnOutsideTap = (event: PointerEvent) => {
      if (!(event.target as Element).closest('.debt-menu-wrap')) setDebtMenu(null)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDebtMenu(null)
    }
    document.addEventListener('pointerdown', closeOnOutsideTap)
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideTap)
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [debtMenu])

  const loadDebts = async () => {
    const [money, containers] = await Promise.all([
      clientMoneyDebtsRepository.getForClient(client.id),
      clientContainerDebtsRepository.getForClient(client.id),
    ])
    setMoneyDebts(money)
    setContainerDebts(containers.filter((debt) => debt.quantity > 0))
  }

  useEffect(() => {
    const load = async () => {
      try {
        const [types, , operationResult] = await Promise.all([
          containerTypesRepository.getAll(),
          loadDebts(),
          supabase
            .from('operations')
            .select(
              'id,type,created_at,operation_items(price,product:products(name),measurements(gross_weight,container_count,custom_container_weight,container_type:container_types(weight),additional_tares:measurement_tares(container_count,custom_container_weight,container_type:container_types(weight))))',
            )
            .eq('client_id', client.id)
            .order('created_at', { ascending: false })
            .limit(5),
        ])
        if (operationResult.error) throw operationResult.error
        setContainerTypes(types.filter((type) => !type.archived))
        setOperations(operationResult.data as unknown as ClientOperationRow[])
        setRelatedDataLoaded(true)
      } catch (requestError) {
        setError(friendlyError(requestError, 'Не удалось загрузить карточку клиента'))
      }
    }
    void load()
  }, [client.id])

  const openMoneyEditor = (debt: ClientMoneyDebt | null) => {
    setMoneyEditor(debt)
    setMoneySide(debt?.side === 'me' ? 'me' : 'client')
    setMoneyAmount(debt ? String(debt.amount) : '')
    setMoneyComment(debt?.comment ?? '')
  }

  const saveMoney = async () => {
    try {
      await clientMoneyDebtsRepository.save(
        client.id,
        {
          side: moneySide,
          amount: Math.max(0, Number(moneyAmount) || 0),
          comment: moneyComment.trim() || null,
        },
        moneyEditor?.id,
      )
      await loadDebts()
      setMoneyEditor(undefined)
    } catch (requestError) {
      setError(friendlyError(requestError, 'Не удалось сохранить денежный долг'))
    }
  }

  const deleteMoney = async (id: string) => {
    try {
      await clientMoneyDebtsRepository.delete(id)
      await loadDebts()
    } catch (requestError) {
      setError(friendlyError(requestError, 'Не удалось удалить денежный долг'))
    }
  }

  const openContainerEditor = (debt: ClientContainerDebt | null) => {
    setContainerEditor(debt)
    setContainerTypeId(debt?.container_type_id ?? containerTypes[0]?.id ?? '')
    setContainerSide(debt?.side === 'receive' ? 'receive' : 'return')
    setContainerQuantity(debt ? String(debt.quantity) : '')
  }

  const saveContainer = async () => {
    try {
      await clientContainerDebtsRepository.save(
        client.id,
        {
          container_type_id: containerTypeId,
          side: containerSide,
          quantity: Math.max(0, Math.trunc(Number(containerQuantity) || 0)),
        },
        containerEditor?.id,
      )
      await loadDebts()
      setContainerEditor(undefined)
    } catch (requestError) {
      setError(friendlyError(requestError, 'Не удалось сохранить тару'))
    }
  }

  const deleteContainer = async (id: string) => {
    try {
      await clientContainerDebtsRepository.delete(id)
      await loadDebts()
    } catch (requestError) {
      setError(friendlyError(requestError, 'Не удалось удалить долг по таре'))
    }
  }

  const setVisibility = async (archived: boolean) => {
    if (isChangingVisibility) return
    setIsChangingVisibility(true)
    setError(null)
    try {
      const updated = await clientsRepository.update(client.id, { archived })
      setConfirmation(null)
      setMenuOpen(false)
      onVisibilityChanged(updated)
    } catch (requestError) {
      setError(friendlyError(requestError, archived ? 'Не удалось скрыть клиента' : 'Не удалось вернуть клиента в список'))
    } finally {
      setIsChangingVisibility(false)
    }
  }

  const deleteClient = async () => {
    if (isChangingVisibility) return
    setIsChangingVisibility(true)
    setError(null)
    setDeleteBecameUnsafe(false)
    try {
      await clientsRepository.delete(client.id)
      onDeleted()
    } catch (requestError) {
      if (requestError instanceof ClientHasRelatedDataError) {
        setDeleteBecameUnsafe(true)
        setError('Клиента нельзя удалить, потому что у него есть история или долги.')
      } else {
        setError(friendlyError(requestError, 'Не удалось удалить клиента'))
      }
    } finally {
      setIsChangingVisibility(false)
    }
  }

  const openInline = (field: 'name' | 'phone' | 'location' | 'notes') => {
    if (field === 'location') {
      setInlineField('location')
      setInlineValue(client.location ?? '')
      setLocationSelectorOpen(true)
      return
    }
    setInlineField(field)
    setInlineValue(field === 'phone' ? formatPhoneInput(client.phone ?? '') : client[field] ?? '')
  }

  const saveInline = async () => {
    if (!inlineField || isInlineSaving || (inlineField === 'name' && !inlineValue.trim())) return
    setIsInlineSaving(true)
    try {
      const value = inlineValue.trim() || null
      const updated = await clientsRepository.update(client.id, { [inlineField]: value })
      setInlineField(null)
      onClientChanged(updated)
    } catch (requestError) {
      setError(friendlyError(requestError, 'Не удалось сохранить изменение'))
    } finally {
      setIsInlineSaving(false)
    }
  }

  const cancelInline = () => {
    if (!isInlineSaving) setInlineField(null)
  }

  const copyPhone = async () => {
    if (!client.phone) return
    try {
      await navigator.clipboard.writeText(phoneHref(client.phone))
      setCopyToast(true)
    } catch {
      setError('Не удалось скопировать номер')
    }
  }

  const handleEmptyPhoneTap = () => {
    const now = Date.now()
    if (now - emptyPhoneTapAt.current < 450) {
      emptyPhoneTapAt.current = 0
      openInline('phone')
      return
    }
    emptyPhoneTapAt.current = now
  }

  const selectLocation = (location: Location) => {
    setInlineField('location')
    setInlineValue(location.name)
    setLocationSelectorOpen(false)
  }

  const setClientTags = async (tagIds: string[]) => {
    setPendingTagIds(tagIds)
    try {
      await clientTagsRepository.setForClient(client.id, tagIds)
      await onTagsChanged()
    } catch (requestError) {
      setPendingTagIds(null)
      setError(friendlyError(requestError, 'Не удалось изменить теги клиента'))
    }
  }

  const displayedTags = pendingTagIds
    ? pendingTagIds.map((id) => allTags.find((tag) => tag.id === id)).filter((tag): tag is ClientTag => Boolean(tag))
    : tags

  const hasRelatedData = operations.length > 0 || moneyDebts.length > 0 || containerDebts.length > 0

  const groupedContainerDebts = containerTypes
    .map((type) => ({ type, debts: containerDebts.filter((debt) => debt.container_type_id === type.id) }))
    .filter((group) => group.debts.length > 0)

  return (
    <main className="client-card-page">
      <header className="client-card-header">
        <BackButton onClick={onBack} label={backLabel.replace(/^←\s*/, '')} />
        <button type="button" aria-label="Действия клиента" onClick={() => setMenuOpen(!menuOpen)}>⋮</button>
        {menuOpen && (
          <div className="client-context-menu">
            <button type="button" onClick={onEdit}>Редактировать клиента</button>
            <button type="button" onClick={() => {
              setError(null)
              if (client.archived) void setVisibility(false)
              else setConfirmation('hide')
            }}>
              {client.archived ? 'Вернуть в список' : 'Скрыть из списка'}
            </button>
            {relatedDataLoaded && !hasRelatedData && (
              <button type="button" className="danger-text" onClick={() => { setError(null); setDeleteBecameUnsafe(false); setConfirmation('delete'); setMenuOpen(false) }}>
                Удалить клиента
              </button>
            )}
          </div>
        )}
      </header>

      <section className="client-data">
        {inlineField === 'name' ? <div ref={inlineEditorRef} className="client-inline-editor"><input aria-label="Имя клиента" autoFocus value={inlineValue} onChange={(event) => setInlineValue(event.target.value)} /><div className="client-inline-actions"><button type="button" aria-label="Сохранить имя" disabled={isInlineSaving} onClick={() => void saveInline()}>✓</button><button type="button" aria-label="Отменить изменение имени" disabled={isInlineSaving} onClick={cancelInline}>✕</button></div></div> : <h1><button type="button" className="client-inline-value" onClick={() => openInline('name')}>{client.name}</button></h1>}
        {client.archived && <span className="client-hidden-indicator">Скрыт из списка</span>}
        <div className="client-contact-lines">
          {inlineField === 'phone' ? <div ref={inlineEditorRef} className="client-inline-editor"><input aria-label="Телефон" autoFocus type="tel" inputMode="tel" placeholder="+375 XX XXX-XX-XX" value={inlineValue} onChange={(event) => setInlineValue(formatPhoneInput(event.target.value))} /><div className="client-inline-actions"><button type="button" aria-label="Сохранить телефон" disabled={isInlineSaving} onClick={() => void saveInline()}>✓</button><button type="button" aria-label="Отменить изменение телефона" disabled={isInlineSaving} onClick={cancelInline}>✕</button></div></div> : client.phone ? <button type="button" className="client-phone" onClick={() => void copyPhone()}>{formatPhoneDisplay(client.phone)}</button> : <div className="client-empty-phone-row"><span>Телефон</span><button type="button" aria-label="Добавить телефон двойным нажатием" title="Дважды нажмите, чтобы добавить" onClick={handleEmptyPhoneTap} onDoubleClick={() => openInline('phone')}><span aria-hidden="true">&nbsp;</span></button></div>}
          {inlineField === 'location' ? <div className="client-inline-editor"><button type="button" className="location-field-button" onClick={() => setLocationSelectorOpen(true)}>{inlineValue || 'Выбрать или создать'}</button><div className="client-inline-actions"><button type="button" aria-label="Сохранить населенный пункт" disabled={isInlineSaving} onClick={() => void saveInline()}>✓</button><button type="button" aria-label="Отменить изменение населенного пункта" disabled={isInlineSaving} onClick={cancelInline}>✕</button></div></div> : <button type="button" className="client-inline-value client-location-value" onClick={() => openInline('location')}><span aria-hidden="true">⌖</span>{client.location || 'Добавить населённый пункт'}</button>}
        </div>
        <div className="client-card-tags"><ClientTagChips tags={displayedTags} removable onRemove={(id) => void setClientTags(displayedTags.filter((tag) => tag.id !== id).map((tag) => tag.id))} /><button type="button" className="add-client-tag-button" onClick={() => setTagSelectorOpen(true)}>{displayedTags.length ? '+ Тег' : '+ Добавить тег'}</button></div>
        {inlineField === 'notes' ? <div ref={inlineEditorRef} className="client-inline-editor client-inline-notes"><textarea aria-label="Заметка" autoFocus value={inlineValue} onChange={(event) => setInlineValue(event.target.value)} /><div className="client-inline-actions"><button type="button" aria-label="Сохранить заметку" disabled={isInlineSaving} onClick={() => void saveInline()}>✓</button><button type="button" aria-label="Отменить изменение заметки" disabled={isInlineSaving} onClick={cancelInline}>✕</button></div></div> : <button type="button" className="client-note-action" onClick={() => openInline('notes')}><span aria-hidden="true">📝</span><span>{client.notes || 'Добавить заметку'}</span></button>}
        {selectionMode && <button type="button" onClick={onSelect}>Выбрать клиента</button>}
      </section>

      {copyToast && <div className="client-copy-toast" role="status">Скопировано</div>}

      {tagSelectorOpen && <TagSelector tags={allTags} selectedIds={displayedTags.map((tag) => tag.id)} onToggle={(tag) => void setClientTags(displayedTags.some((item) => item.id === tag.id) ? displayedTags.filter((item) => item.id !== tag.id).map((item) => item.id) : [...displayedTags.map((item) => item.id), tag.id])} onClose={() => setTagSelectorOpen(false)} onTagsChanged={onTagsChanged} />}
      {locationSelectorOpen && <LocationSelector locations={locations} onSelect={selectLocation} onClose={() => { setLocationSelectorOpen(false); if (inlineField === 'location' && inlineValue === (client.location ?? '')) setInlineField(null) }} onLocationsChanged={onLocationsChanged} />}

      <section className="client-debts">
        <h2>Долги</h2>
        <div className="debt-block">
          <div className="debt-heading"><h3>Деньги</h3>{moneyEditor === undefined && <button type="button" onClick={() => openMoneyEditor(null)}>+ Добавить</button>}</div>
          {moneyEditor !== undefined ? (
            <div className="debt-editor">
              <div className="choice-row">
                <button type="button" className={moneySide === 'me' ? 'selected' : ''} onClick={() => setMoneySide('me')}>Я должен</button>
                <button type="button" className={moneySide === 'client' ? 'selected' : ''} onClick={() => setMoneySide('client')}>Мне должны</button>
              </div>
              <label>Сумма, {currency}<input type="number" min="0" step="0.01" value={moneyAmount} onChange={(event) => setMoneyAmount(event.target.value)} /></label>
              <label>Комментарий<input value={moneyComment} onChange={(event) => setMoneyComment(event.target.value)} /></label>
              <div className="editor-actions"><button type="button" onClick={() => setMoneyEditor(undefined)}>Отмена</button><button type="button" onClick={() => void saveMoney()}>Сохранить</button></div>
            </div>
          ) : moneyDebts.length === 0 ? <p className="client-section-empty">Долгов нет</p> : moneyDebts.map((debt) => (
            <div className="debt-item" key={debt.id}>
              <p><strong>{debt.side === 'me' ? 'Я должен' : 'Мне должны'} {formatMoney(debt.amount, currency)}</strong><span>{debt.comment ? `${debt.comment} · ` : ''}{formatOperationDate(new Date(debt.created_at))}</span></p>
              <div className="debt-menu-wrap"><button type="button" className="debt-menu-trigger" aria-label="Действия денежного долга" onClick={() => setDebtMenu(debtMenu?.id === debt.id ? null : { kind: 'money', id: debt.id })}>⋮</button>{debtMenu?.kind === 'money' && debtMenu.id === debt.id && <div className="debt-context-menu" role="menu"><button type="button" role="menuitem" onClick={() => { setDebtMenu(null); openMoneyEditor(debt) }}>Изменить</button><button type="button" role="menuitem" className="danger-text" onClick={() => { setDebtMenu(null); void deleteMoney(debt.id) }}>Удалить</button></div>}</div>
            </div>
          ))}
        </div>

        <div className="debt-block">
          <div className="debt-heading"><h3>Тара</h3>{containerEditor === undefined && <button type="button" onClick={() => openContainerEditor(null)}>+ Добавить</button>}</div>
          {containerEditor !== undefined ? (
            <div className="debt-editor">
              <label>Тип тары<select value={containerTypeId} onChange={(event) => setContainerTypeId(event.target.value)}>{containerTypes.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}</select></label>
              <div className="choice-row">
                <button type="button" className={containerSide === 'return' ? 'selected' : ''} onClick={() => setContainerSide('return')}>Вернуть</button>
                <button type="button" className={containerSide === 'receive' ? 'selected' : ''} onClick={() => setContainerSide('receive')}>Получить</button>
              </div>
              <label>Количество<input type="number" min="0" step="1" value={containerQuantity} onChange={(event) => setContainerQuantity(event.target.value)} /></label>
              <div className="editor-actions"><button type="button" onClick={() => setContainerEditor(undefined)}>Отмена</button><button type="button" onClick={() => void saveContainer()}>Сохранить</button></div>
            </div>
          ) : groupedContainerDebts.length === 0 ? <p className="client-section-empty">Долгов нет</p> : groupedContainerDebts.map((group) => (
            <div className="container-debt-group" key={group.type.id}>
              {group.debts.map((debt) => (
                <div className="debt-item" key={debt.id}>
                  <p><strong>{debt.side === 'return' ? 'Вернуть' : 'Получить'} {debt.quantity} шт.</strong><span>{group.type.name} · {formatOperationDate(new Date(debt.created_at))}</span></p>
                  <div className="debt-menu-wrap"><button type="button" className="debt-menu-trigger" aria-label="Действия долга по таре" onClick={() => setDebtMenu(debtMenu?.id === debt.id ? null : { kind: 'container', id: debt.id })}>⋮</button>{debtMenu?.kind === 'container' && debtMenu.id === debt.id && <div className="debt-context-menu" role="menu"><button type="button" role="menuitem" onClick={() => { setDebtMenu(null); openContainerEditor(debt) }}>Изменить</button><button type="button" role="menuitem" className="danger-text" onClick={() => { setDebtMenu(null); void deleteContainer(debt.id) }}>Удалить</button></div>}</div>
                </div>
              ))}
            </div>
          ))}
        </div>
        {error && <p role="alert">{error}</p>}
      </section>

      <section className="client-operations">
        <h2>Операции</h2>
        {operations.length === 0 ? <p className="client-section-empty">Операций нет</p> : operations.map((operation) => (
          <button type="button" className="client-operation" key={operation.id} onClick={() => onOpenOperation(operation.id, client.id)}>
            <header><time dateTime={operation.created_at}>{formatOperationDate(new Date(operation.created_at))}</time><strong className={`operation-badge operation-${operation.type.toLowerCase()}`}>{operation.type === 'Purchase' ? '↓ Приемка' : '↑ Продажа'}</strong></header>
            {operation.operation_items.map((item, index) => {
              const netWeight = item.measurements.reduce((total, measurement) => roundWeight(total + getNetWeight(measurement)), 0)
              return <div className="client-operation-item" key={`${operation.id}-${index}`}><p><strong>{item.product?.name ?? 'Без названия'}</strong> · {formatMoney(item.price, currency)}/кг</p><p>Всего {formatWeight(netWeight)} / {formatMoney(roundMoney(netWeight * item.price), currency)}</p></div>
            })}
          </button>
        ))}
      </section>

      {confirmation && (
        <div className="history-sheet-backdrop" onClick={() => !isChangingVisibility && setConfirmation(null)}>
          <section className="history-sheet" role="dialog" aria-modal="true" aria-labelledby="client-confirmation-title" onClick={(event) => event.stopPropagation()}>
            <h2 id="client-confirmation-title">{confirmation === 'delete' ? 'Удалить клиента?' : 'Скрыть клиента из списка?'}</h2>
            <strong>{client.name}</strong>
            {confirmation === 'delete' && client.phone && <span>{formatPhoneDisplay(client.phone)}</span>}
            <p>{confirmation === 'delete' ? 'Это действие нельзя отменить.' : 'История операций и долги сохранятся. Клиент перестанет отображаться в основном списке.'}</p>
            {error && <p role="alert">{error}</p>}
            <div className="history-sheet-actions">
              <button type="button" disabled={isChangingVisibility} onClick={() => setConfirmation(null)}>Отмена</button>
              <button
                type="button"
                className={confirmation === 'delete' && !deleteBecameUnsafe ? 'history-delete-confirm' : ''}
                disabled={isChangingVisibility}
                onClick={() => confirmation === 'hide' || deleteBecameUnsafe ? void setVisibility(true) : void deleteClient()}
              >
                {isChangingVisibility ? 'Подождите...' : confirmation === 'hide' || deleteBecameUnsafe ? 'Скрыть' : 'Удалить'}
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  )
}

function Clients({ selectionMode, initialClientId, initialCreateName, initialClientBackToList = false, onBack, onSelect, onClientCreated, onClientUpdated, onClientDeleted, onOpenOperation, onTagsChanged, onTopLevelChange }: ClientsProps) {
  const cachedClients = clientsRepository.getCachedAll()
  const cachedTagData = clientTagsRepository.getCachedData()
  const [clients, setClients] = useState<Client[]>(cachedClients ?? [])
  const [search, setSearch] = useState('')
  const [view, setView] = useState<'list' | 'form' | 'card'>(initialCreateName ? 'form' : 'list')
  const [activeClient, setActiveClient] = useState<Client | null>(null)
  const [editingClient, setEditingClient] = useState<Client | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [clientFormDraft, setClientFormDraft] = useState<ClientFormDraft | null>(initialCreateName ? { name: initialCreateName, phone: '', location: '', notes: '', tagIds: [] } : null)
  const [returnToClientForm, setReturnToClientForm] = useState(false)
  const [clientListMode, setClientListMode] = useState<'active' | 'hidden'>('active')
  const [multiSelect, setMultiSelect] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [massSummary, setMassSummary] = useState<{ deleteIds: string[]; hideIds: string[] } | null>(null)
  const [isMassChanging, setIsMassChanging] = useState(false)
  const [relatedClientIds, setRelatedClientIds] = useState<Set<string>>(new Set())
  const [relatedClientsLoaded, setRelatedClientsLoaded] = useState(false)
  const [listMenuClientId, setListMenuClientId] = useState<string | null>(null)
  const [listDeletionClient, setListDeletionClient] = useState<Client | null>(null)
  const [tags, setTags] = useState<ClientTag[]>(() => cachedTagData?.tags.filter((tag) => !tag.archived) ?? [])
  const [tagsByClientId, setTagsByClientId] = useState<Record<string, ClientTag[]>>(() => cachedTagData ? mapClientTags(cachedTagData) : {})
  const [selectedTagIds, setSelectedTagIds] = useState<Set<string>>(new Set())
  const [draftTagIds, setDraftTagIds] = useState<Set<string>>(new Set())
  const [tagFilterOpen, setTagFilterOpen] = useState(false)
  const [locations, setLocations] = useState<Location[]>(() => locationsRepository.getCachedAll() ?? [])
  const [selectedLocations, setSelectedLocations] = useState<Set<string>>(new Set())
  const [draftLocations, setDraftLocations] = useState<Set<string>>(new Set())
  const [locationFilterOpen, setLocationFilterOpen] = useState(false)

  useEffect(() => {
    onTopLevelChange?.(view === 'list' && !selectionMode && (!initialClientId || initialClientBackToList))
  }, [initialClientBackToList, initialClientId, onTopLevelChange, selectionMode, view])

  const loadTags = async () => {
    const data = await clientTagsRepository.getData()
    const activeTags = data.tags.filter((tag) => !tag.archived)
    const activeIds = new Set(activeTags.map((tag) => tag.id))
    setTags(activeTags)
    setTagsByClientId(mapClientTags(data))
    setSelectedTagIds((current) => new Set([...current].filter((id) => activeIds.has(id))))
  }

  const refreshTags = async () => {
    await loadTags()
    onTagsChanged()
  }

  const loadLocations = async () => setLocations(await locationsRepository.getAll())

  useEffect(() => {
    const load = async () => {
      try {
        const [loaded] = await Promise.all([clientsRepository.getAll(), loadTags(), loadLocations()])
        setClients(loaded)
        if (initialClientId) {
          const requested = loaded.find((client) => client.id === initialClientId)
          if (requested) { setActiveClient(requested); setView('card') }
        }
      } catch (requestError) {
        setError(friendlyError(requestError, 'Не удалось загрузить клиентов'))
      }
    }
    void load()
  }, [initialClientId])

  const toggleListMenu = async (client: Client) => {
    if (listMenuClientId === client.id) {
      setListMenuClientId(null)
      return
    }
    setListMenuClientId(client.id)
    setRelatedClientsLoaded(false)
    try {
      const hasRelatedData = await clientsRepository.hasRelatedData(client.id)
      setRelatedClientIds((current) => {
        const next = new Set(current)
        if (hasRelatedData) next.add(client.id)
        else next.delete(client.id)
        return next
      })
      setRelatedClientsLoaded(true)
    } catch (requestError) {
      setError(friendlyError(requestError, 'Не удалось проверить связи клиента'))
      setListMenuClientId(null)
    }
  }

  const filteredClients = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('ru-RU')
    const phoneQuery = normalizePhone(search)
    const showHidden = !selectionMode && clientListMode === 'hidden'
    const visibleClients = clients.filter((client) => client.archived === showHidden)
    const taggedClients = selectedTagIds.size > 0
      ? visibleClients.filter((client) => tagsByClientId[client.id]?.some((tag) => selectedTagIds.has(tag.id)))
      : visibleClients
    const locatedClients = selectedLocations.size > 0
      ? taggedClients.filter((client) => client.location && selectedLocations.has(client.location.trim().toLocaleLowerCase('ru-RU')))
      : taggedClients
    if (!query) return locatedClients
    return locatedClients.filter((client) => client.name.toLocaleLowerCase('ru-RU').includes(query)
      || Boolean(phoneQuery && normalizePhone(client.phone ?? '').includes(phoneQuery)))
  }, [clientListMode, clients, search, selectedLocations, selectedTagIds, selectionMode, tagsByClientId])

  const toggleSelected = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const prepareMassAction = async () => {
    if (selectedIds.size === 0) return
    setError(null)
    try {
      const ids = [...selectedIds]
      const relatedIds = await clientsRepository.getIdsWithRelatedData(ids)
      setMassSummary({
        deleteIds: ids.filter((id) => !relatedIds.has(id)),
        hideIds: ids.filter((id) => relatedIds.has(id)),
      })
    } catch (requestError) {
      setError(friendlyError(requestError, 'Не удалось проверить выбранных клиентов'))
    }
  }

  const restoreSelected = async () => {
    if (selectedIds.size === 0 || isMassChanging) return
    setIsMassChanging(true)
    setError(null)
    try {
      const restored = await Promise.all(
        [...selectedIds].map((id) => clientsRepository.update(id, { archived: false })),
      )
      restored.forEach(onClientUpdated)
      setClients(await clientsRepository.getAll())
      setSelectedIds(new Set())
      setMultiSelect(false)
    } catch (requestError) {
      setError(friendlyError(requestError, 'Не удалось вернуть выбранных клиентов'))
    } finally {
      setIsMassChanging(false)
    }
  }

  const setClientVisibilityFromList = async (client: Client, archived: boolean) => {
    setError(null)
    try {
      const updated = await clientsRepository.update(client.id, { archived })
      setClients((current) => current.map((item) => item.id === updated.id ? updated : item))
      onClientUpdated(updated)
      setListMenuClientId(null)
    } catch (requestError) {
      setError(friendlyError(requestError, archived ? 'Не удалось скрыть клиента' : 'Не удалось вернуть клиента в список'))
    }
  }

  const deleteClientFromList = async () => {
    if (!listDeletionClient || isMassChanging) return
    setIsMassChanging(true)
    setError(null)
    try {
      await clientsRepository.delete(listDeletionClient.id)
      setClients((current) => current.filter((client) => client.id !== listDeletionClient.id))
      onClientDeleted(listDeletionClient.id)
      setListDeletionClient(null)
    } catch (requestError) {
      setError(requestError instanceof ClientHasRelatedDataError
        ? 'Клиента нельзя удалить, потому что у него есть история или долги.'
        : friendlyError(requestError, 'Не удалось удалить клиента'))
    } finally {
      setIsMassChanging(false)
    }
  }

  const applyMassAction = async () => {
    if (!massSummary || isMassChanging) return
    setIsMassChanging(true)
    setError(null)
    const ids = [...massSummary.deleteIds, ...massSummary.hideIds]
    const deletedIds: string[] = []
    const hiddenClients: Client[] = []

    try {
      const relatedIds = await clientsRepository.getIdsWithRelatedData(ids)
      for (const id of ids) {
        if (relatedIds.has(id)) {
          const hidden = await clientsRepository.update(id, { archived: true })
          hiddenClients.push(hidden)
          continue
        }

        try {
          await clientsRepository.delete(id)
          deletedIds.push(id)
        } catch (requestError) {
          if (!(requestError instanceof ClientHasRelatedDataError)) throw requestError
          const hidden = await clientsRepository.update(id, { archived: true })
          hiddenClients.push(hidden)
        }
      }

      setMassSummary(null)
      setSelectedIds(new Set())
      setMultiSelect(false)
      setClients(await clientsRepository.getAll())
    } catch (requestError) {
      setError(friendlyError(requestError, 'Не удалось обработать выбранных клиентов'))
    } finally {
      if (deletedIds.length > 0 || hiddenClients.length > 0) {
        const hiddenById = new Map(hiddenClients.map((client) => [client.id, client]))
        setClients((current) => current
          .filter((client) => !deletedIds.includes(client.id))
          .map((client) => hiddenById.get(client.id) ?? client))
        deletedIds.forEach(onClientDeleted)
        hiddenClients.forEach(onClientUpdated)
      }
      setIsMassChanging(false)
    }
  }

  if (view === 'form') {
    return <ClientForm client={editingClient} clients={clients} draft={clientFormDraft} tags={tags} tagsByClientId={tagsByClientId} locations={locations} initialTagIds={editingClient ? (tagsByClientId[editingClient.id] ?? []).map((tag) => tag.id) : []} onTagsChanged={refreshTags} onLocationsChanged={() => void loadLocations()} onCancel={() => { setClientFormDraft(null); if (initialCreateName) onBack(); else setView(editingClient ? 'card' : 'list') }} onOpenExisting={(existing, draft) => {
      setClientFormDraft(draft)
      setReturnToClientForm(true)
      setActiveClient(existing)
      setView('card')
    }} onSaved={async (saved) => {
      setClients((current) => current.some((item) => item.id === saved.id)
        ? current.map((item) => item.id === saved.id ? saved : item)
        : [saved, ...current])
      onClientUpdated(saved)
      void loadTags()
      onTagsChanged()
      setClientFormDraft(null)
      setActiveClient(saved)
      const wasEditing = Boolean(editingClient)
      setEditingClient(null)
      if (!wasEditing && onClientCreated) {
        await onClientCreated(saved)
        return
      }
      setView(wasEditing ? 'card' : 'list')
    }} />
  }

  if (view === 'card' && activeClient) {
    return <ClientCard client={activeClient} tags={tagsByClientId[activeClient.id] ?? []} allTags={tags} locations={locations} selectionMode={selectionMode} backLabel={returnToClientForm ? '← Назад' : initialClientId && !initialClientBackToList ? '← История' : selectionMode ? '← Назад' : '← Клиенты'} onBack={() => {
      if (returnToClientForm) {
        setReturnToClientForm(false)
        setActiveClient(null)
        setView('form')
      } else if (initialClientId && !initialClientBackToList) onBack()
      else setView('list')
    }} onSelect={() => onSelect(activeClient)} onEdit={() => { setClientFormDraft(null); setEditingClient(activeClient); setView('form') }} onClientChanged={(updated) => { setClients((current) => current.map((item) => item.id === updated.id ? updated : item)); setActiveClient(updated); onClientUpdated(updated) }} onTagsChanged={refreshTags} onLocationsChanged={() => void loadLocations()} onVisibilityChanged={(updated) => {
      setClients((current) => current.map((item) => item.id === updated.id ? updated : item))
      setActiveClient(updated)
      onClientUpdated(updated)
      if (updated.archived && !initialClientId) { setActiveClient(null); setView('list') }
    }} onDeleted={() => {
      setClients((current) => current.filter((item) => item.id !== activeClient.id))
      onClientDeleted(activeClient.id)
      setActiveClient(null)
      setView('list')
    }} onOpenOperation={(operationId, clientId) => onOpenOperation(operationId, clientId, !initialClientId || initialClientBackToList)} />
  }

  return (
    <main className="clients-page">
      <PageHeader className="clients-header" title="Клиенты" onBack={selectionMode ? onBack : undefined} />
      {!selectionMode && (
        <div className="client-list-filters" aria-label="Фильтр клиентов">
          <button type="button" className={clientListMode === 'active' ? 'selected' : ''} onClick={() => { setClientListMode('active'); setMultiSelect(false); setSelectedIds(new Set()) }}>Активные</button>
          <button type="button" className={clientListMode === 'hidden' ? 'selected' : ''} onClick={() => { setClientListMode('hidden'); setMultiSelect(false); setSelectedIds(new Set()) }}>Скрытые</button>
        </div>
      )}
      <input type="search" aria-label="Поиск клиентов" placeholder="Поиск по имени или телефону" value={search} onChange={(event) => setSearch(event.target.value)} />
      {multiSelect && (
        <div className="clients-selection-bar">
          <strong>Выбрано: {selectedIds.size}</strong>
          <div>
            <button type="button" onClick={() => { setMultiSelect(false); setSelectedIds(new Set()) }}>Отмена</button>
            <button type="button" className={clientListMode === 'active' ? 'danger-text' : ''} disabled={selectedIds.size === 0 || isMassChanging} onClick={() => clientListMode === 'hidden' ? void restoreSelected() : void prepareMassAction()}>
              {isMassChanging ? 'Обработка...' : clientListMode === 'hidden' ? 'Вернуть' : 'Удалить'}
            </button>
          </div>
        </div>
      )}
      {!multiSelect && <div className="client-list-toolbar">
        <div className="client-list-header">
          <strong>{clientListMode === 'hidden' && !selectionMode ? 'Скрытые' : 'Клиенты'} · {filteredClients.length}</strong>
        </div>
        <div className="client-compact-filters"><button type="button" onClick={() => { setDraftTagIds(new Set(selectedTagIds)); setTagFilterOpen(true) }}>Теги{selectedTagIds.size > 0 ? ` · ${selectedTagIds.size}` : ''}</button><button type="button" onClick={() => { setDraftLocations(new Set(selectedLocations)); setLocationFilterOpen(true) }}>Города{selectedLocations.size > 0 ? ` · ${selectedLocations.size}` : ''}</button>{!selectionMode && <button type="button" className="clients-select-button" onClick={() => { setMultiSelect(true); setSelectedIds(new Set()) }}>Выбрать</button>}</div>
      </div>}
      {!multiSelect && clientListMode === 'active' && <div className="clients-list-actions">
        <button type="button" className="add-client-button" onClick={() => { setClientFormDraft(null); setEditingClient(null); setView('form') }}>+ Добавить клиента</button>
      </div>}
      {error && <p role="alert">{error}</p>}
      <div className="clients-list">
        {filteredClients.map((client) => multiSelect ? (
          <button type="button" className={`client-list-item client-list-selectable${selectedIds.has(client.id) ? ' selected' : ''}`} aria-pressed={selectedIds.has(client.id)} key={client.id} onClick={() => toggleSelected(client.id)}>
            <span className="client-list-copy"><strong>{client.name}</strong>{client.phone && <span>{formatPhoneDisplay(client.phone)}</span>}{client.location && <span className="client-location-preview">{client.location}</span>}{client.notes?.trim() && <span className="client-note-preview">{client.notes.trim()}</span>}<ClientTagChips tags={tagsByClientId[client.id] ?? []} limit={3} /></span>
            {selectedIds.has(client.id) && <span className="client-selection-check" aria-hidden="true">✓</span>}
          </button>
        ) : (
          <article className="client-list-item client-list-row" key={client.id}>
            <button type="button" className="client-list-main" onClick={() => { setReturnToClientForm(false); setActiveClient(client); setView('card') }}>
              <strong>{client.name}</strong>
              {client.phone && <span>{formatPhoneDisplay(client.phone)}</span>}
              {client.location && <span className="client-location-preview">{client.location}</span>}
              {client.notes?.trim() && <span className="client-note-preview">{client.notes.trim()}</span>}
              <ClientTagChips tags={tagsByClientId[client.id] ?? []} limit={3} />
            </button>
            {!selectionMode && <button type="button" className="client-list-menu-button" aria-label={`Действия клиента ${client.name}`} onClick={() => void toggleListMenu(client)}>⋮</button>}
            {listMenuClientId === client.id && (
              <>
                <button type="button" className="client-list-menu-dismiss" aria-label="Закрыть меню" onClick={() => setListMenuClientId(null)} />
                <div className="client-list-context-menu" role="menu">
                  {client.archived ? (
                    <>
                      <button type="button" role="menuitem" onClick={() => void setClientVisibilityFromList(client, false)}>Вернуть в список</button>
                      <button type="button" role="menuitem" onClick={() => { setActiveClient(client); setEditingClient(client); setClientFormDraft(null); setListMenuClientId(null); setView('form') }}>Редактировать</button>
                    </>
                  ) : (
                    <>
                      <button type="button" role="menuitem" onClick={() => { setActiveClient(client); setEditingClient(client); setClientFormDraft(null); setListMenuClientId(null); setView('form') }}>Редактировать</button>
                      <button type="button" role="menuitem" onClick={() => void setClientVisibilityFromList(client, true)}>Скрыть из списка</button>
                    </>
                  )}
                  {relatedClientsLoaded && !relatedClientIds.has(client.id) && (
                    <button type="button" role="menuitem" className="danger-text" onClick={() => { setListDeletionClient(client); setListMenuClientId(null) }}>
                      {client.archived ? 'Удалить окончательно' : 'Удалить'}
                    </button>
                  )}
                </div>
              </>
            )}
          </article>
        ))}
        {!error && filteredClients.length === 0 && <p>Клиентов не найдено.</p>}
      </div>
      {tagFilterOpen && (
        <TagSelector
          tags={tags}
          selectedIds={[...draftTagIds]}
          title="Фильтр по тегам"
          onToggle={(tag) => setDraftTagIds((current) => { const next = new Set(current); if (next.has(tag.id)) next.delete(tag.id); else next.add(tag.id); return next })}
          onClose={() => setTagFilterOpen(false)}
          onTagsChanged={refreshTags}
          onTagDeleted={(id) => setDraftTagIds((current) => { const next = new Set(current); next.delete(id); return next })}
          onReset={() => setDraftTagIds(new Set())}
          onApply={() => { setSelectedTagIds(new Set(draftTagIds)); setTagFilterOpen(false) }}
        />
      )}
      {locationFilterOpen && (
        <LocationFilterSheet locations={locations} selected={draftLocations} onSelectedChange={setDraftLocations} onLocationCreated={(location) => setLocations((current) => current.some((item) => item.id === location.id) ? current : [...current, location].sort((left, right) => left.name.localeCompare(right.name, 'ru')))} onClose={() => setLocationFilterOpen(false)} onApply={() => { setSelectedLocations(new Set(draftLocations)); setLocationFilterOpen(false) }} />
      )}
      {massSummary && (
        <div className="history-sheet-backdrop" onClick={() => !isMassChanging && setMassSummary(null)}>
          <section className="history-sheet" role="dialog" aria-modal="true" aria-labelledby="mass-client-title" onClick={(event) => event.stopPropagation()}>
            <h2 id="mass-client-title">Что сделать с выбранными клиентами?</h2>
            {massSummary.deleteIds.length > 0 && <p>{formatClientActionCount(massSummary.deleteIds.length, 'delete')}</p>}
            {massSummary.hideIds.length > 0 && <p>{formatClientActionCount(massSummary.hideIds.length, 'hide').replace(/\.$/, '')}, потому что у них есть история или долги.</p>}
            <div className="history-sheet-actions">
              <button type="button" disabled={isMassChanging} onClick={() => setMassSummary(null)}>Отмена</button>
              <button type="button" disabled={isMassChanging} onClick={() => void applyMassAction()}>{isMassChanging ? 'Обработка...' : 'Продолжить'}</button>
            </div>
          </section>
        </div>
      )}
      {listDeletionClient && (
        <div className="history-sheet-backdrop" onClick={() => !isMassChanging && setListDeletionClient(null)}>
          <section className="history-sheet" role="dialog" aria-modal="true" aria-labelledby="delete-list-client-title" onClick={(event) => event.stopPropagation()}>
            <h2 id="delete-list-client-title">Удалить клиента?</h2>
            <strong>{listDeletionClient.name}</strong>
            {listDeletionClient.phone && <span>{formatPhoneDisplay(listDeletionClient.phone)}</span>}
            <p>Это действие нельзя отменить.</p>
            {error && <p role="alert">{error}</p>}
            <div className="history-sheet-actions">
              <button type="button" disabled={isMassChanging} onClick={() => setListDeletionClient(null)}>Отмена</button>
              <button type="button" className="history-delete-confirm" disabled={isMassChanging} onClick={() => void deleteClientFromList()}>{isMassChanging ? 'Удаление...' : 'Удалить'}</button>
            </div>
          </section>
        </div>
      )}
    </main>
  )
}

export default Clients
