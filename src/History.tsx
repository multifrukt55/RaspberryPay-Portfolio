import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { useAppIdentity } from './AppIdentity'
import { isSupabaseConfigured } from './lib/supabase'
import { formatMoney, formatWeight, getNetWeight, roundMoney, roundWeight } from './lib/operation-display'
import PageHeader from './PageHeader'
import {
  operationsRepository,
  type HistoryOperationRow,
} from './repositories/operations.repository'
import { shiftsRepository, type HistoryShift } from './repositories/shifts.repository'

type HistoryItem = {
  productName: string
  price: number
  netWeight: number
  amount: number
  tareSummary: string
}

type HistoryOperation = {
  id: string
  clientId: string | null
  clientPhone: string | null
  shiftId: string | null
  shift: {
    id: string
    openedAt: Date
    closedAt: Date | null
    isEdited: boolean
  } | null
  type: 'Purchase' | 'Sale'
  clientName: string
  createdAt: Date
  isEdited: boolean
  items: HistoryItem[]
}

type HistoryProps = {
  onEdit: (id: string, dayKey: string) => void
  onOpenClient: (id: string, dayKey: string) => void
  onAddClient: (operationId: string, clientName: string, dayKey: string) => void
  onTopLevelChange?: (isTopLevel: boolean) => void
  initialDayKey?: string | null
}

type HistoryTab = 'operations' | 'debts'

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate())
const addDays = (date: Date, days: number) => {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return startOfDay(next)
}
const dateKey = (date: Date) => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, '0'),
  String(date.getDate()).padStart(2, '0'),
].join('-')
const parseDateKey = (value: string) => {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day)
}
const formatDayTitle = (value: Date) => {
  const today = startOfDay(new Date())
  const formatted = value.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
  if (dateKey(value) === dateKey(today)) return `Сегодня · ${formatted}`
  if (dateKey(value) === dateKey(addDays(today, -1))) return `Вчера · ${formatted}`
  return formatted
}
const operationAmount = (operation: HistoryOperation) => operation.items.reduce((sum, item) => roundMoney(sum + item.amount), 0)
const formatOperationCount = (count: number) => `${count} ${count % 10 === 1 && count % 100 !== 11 ? 'операция' : count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14) ? 'операции' : 'операций'}`
const formatShiftInterval = (shift: HistoryOperation['shift']) => {
  if (!shift) return ''
  const time = (date: Date) => date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  if (!shift.closedAt) {
    const opened = shift.openedAt.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
    return `Открыта · с ${opened} ${time(shift.openedAt)}`
  }
  if (dateKey(shift.openedAt) === dateKey(shift.closedAt)) {
    return `${time(shift.openedAt)}–${time(shift.closedAt)}`
  }
  const dateTime = (date: Date) => `${date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })} ${time(date)}`
  return `${dateTime(shift.openedAt)} → ${dateTime(shift.closedAt)}`
}
const mapHistoryShift = (shift: HistoryShift): NonNullable<HistoryOperation['shift']> => ({
  id: shift.id,
  openedAt: new Date(shift.opened_at),
  closedAt: shift.closed_at ? new Date(shift.closed_at) : null,
  isEdited: shift.is_edited,
})
const shiftOverlapsDay = (shift: NonNullable<HistoryOperation['shift']>, day: Date) => (
  shift.openedAt < addDays(day, 1) && (!shift.closedAt || shift.closedAt >= day)
)
const formatShiftDaySubtitle = (shift: NonNullable<HistoryOperation['shift']>, day: Date) => {
  if (shift.openedAt >= day) return formatShiftInterval(shift)
  if (shift.closedAt && dateKey(shift.closedAt) === dateKey(day)) {
    return `Смена продолжалась до ${shift.closedAt.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`
  }
  return 'Смена продолжалась с предыдущего дня'
}

const getErrorMessage = (error: unknown) => {
  console.error(error)
  return 'Не удалось удалить операцию'
}

const mapOperation = (row: HistoryOperationRow): HistoryOperation => {
  const items = row.operation_items.map((item) => {
    const netWeight = item.measurements.reduce((total, measurement) => roundWeight(total + getNetWeight(measurement)), 0)
    const tareCounts = new Map<string, { label: string; count: number }>()
    item.measurements.forEach((measurement) => {
      const customName = measurement.custom_container_name?.trim()
      const label = measurement.container_type?.name
        ?? (measurement.custom_container_weight !== null
          ? `${customName || 'Своя тара'} · ${formatWeight(measurement.custom_container_weight)}`
          : '')
      if (!label || measurement.container_count <= 0) return
      const key = `${label}:${measurement.custom_container_weight ?? measurement.container_type?.weight ?? ''}`
      const current = tareCounts.get(key)
      tareCounts.set(key, { label, count: (current?.count ?? 0) + measurement.container_count })
      for (const tare of measurement.additional_tares ?? []) {
        const additionalCustomName = tare.custom_container_name?.trim()
        const additionalLabel = tare.container_type?.name
          ?? (tare.custom_container_weight !== null
            ? `${additionalCustomName || 'Своя тара'} · ${formatWeight(tare.custom_container_weight)}`
            : '')
        if (!additionalLabel || tare.container_count <= 0) continue
        const additionalKey = `${additionalLabel}:${tare.custom_container_weight ?? tare.container_type?.weight ?? ''}`
        const additionalCurrent = tareCounts.get(additionalKey)
        tareCounts.set(additionalKey, {
          label: additionalLabel,
          count: (additionalCurrent?.count ?? 0) + tare.container_count,
        })
      }
    })
    return {
      productName: item.product?.name ?? 'Без названия',
      price: item.price,
      netWeight,
      amount: roundMoney(netWeight * item.price),
      tareSummary: [...tareCounts.values()].map(({ label, count }) => `${label} — ${count} шт.`).join(' · '),
    }
  })

  return {
    id: row.id,
    clientId: row.client_id,
    clientPhone: row.client?.phone ?? null,
    shiftId: row.shift_id,
    shift: row.shift ? {
      id: row.shift.id,
      openedAt: new Date(row.shift.opened_at),
      closedAt: row.shift.closed_at ? new Date(row.shift.closed_at) : null,
      isEdited: row.shift.is_edited,
    } : null,
    type: row.type,
    clientName: row.client_name?.trim() || row.client?.name || 'Имя не указано',
    createdAt: new Date(row.created_at),
    isEdited: row.is_edited ?? row.updated_at !== row.created_at,
    items,
  }
}

const getProductBreakdown = (operations: HistoryOperation[], type: HistoryOperation['type']) => {
  const totals = new Map<string, number>()
  operations.filter((operation) => operation.type === type).forEach((operation) => {
    operation.items.forEach((item) => totals.set(item.productName, roundWeight((totals.get(item.productName) ?? 0) + item.netWeight)))
  })
  return [...totals.entries()].sort(([left], [right]) => left.localeCompare(right, 'ru'))
}

function History({ onEdit, onOpenClient, onAddClient, onTopLevelChange, initialDayKey }: HistoryProps) {
  const { currency } = useAppIdentity()
  const initialRangeEnd = initialDayKey ? parseDateKey(initialDayKey) : startOfDay(new Date())
  const initialRangeStart = addDays(initialRangeEnd, -29)
  const initialToExclusive = addDays(initialRangeEnd, 1)
  const cachedRows = operationsRepository.getCachedHistory(initialRangeStart, initialToExclusive)
  const cachedShifts = shiftsRepository.getCachedHistory(initialRangeStart, initialToExclusive)
  const [activeTab, setActiveTab] = useState<HistoryTab>('operations')
  const [rangeStart, setRangeStart] = useState(initialRangeStart)
  const [rangeEnd, setRangeEnd] = useState(initialRangeEnd)
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(initialDayKey ?? null)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [calendarMonth, setCalendarMonth] = useState(new Date(initialRangeEnd.getFullYear(), initialRangeEnd.getMonth(), 1))
  const [operations, setOperations] = useState<HistoryOperation[]>(() => cachedRows?.map(mapOperation) ?? [])
  const [historyShifts, setHistoryShifts] = useState<HistoryShift[]>(cachedShifts ?? [])
  const [expandedBlocks, setExpandedBlocks] = useState<Set<string>>(() => new Set())
  const [isLoading, setIsLoading] = useState(!(cachedRows && cachedShifts))
  const [error, setError] = useState<string | null>(null)
  const [actionOperation, setActionOperation] = useState<HistoryOperation | null>(null)
  const [deletionOperation, setDeletionOperation] = useState<HistoryOperation | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const scrollSafeTapRef = useRef<{
    control: HTMLElement
    pointerId: number
    startX: number
    startY: number
    moved: boolean
  } | null>(null)
  const lastTouchToggleRef = useRef<{ control: HTMLElement; at: number } | null>(null)
  const listReturnRef = useRef<{ dayKey: string; scrollY: number; alignDay: boolean } | null>(null)
  const calendarSelectionRef = useRef(false)

  useEffect(() => onTopLevelChange?.(activeTab === 'debts' || !selectedDayKey), [activeTab, onTopLevelChange, selectedDayKey])

  useEffect(() => {
    let isMounted = true
    const loadOperations = async () => {
      const toExclusive = addDays(rangeEnd, 1)
      const cached = operationsRepository.getCachedHistory(rangeStart, toExclusive)
      const cachedShiftRows = shiftsRepository.getCachedHistory(rangeStart, toExclusive)
      if (cached && cachedShiftRows) {
        setOperations(cached.map(mapOperation))
        setHistoryShifts(cachedShiftRows)
        setIsLoading(false)
        setError(null)
        return
      }
      setIsLoading(true)
      setError(null)
      if (!isSupabaseConfigured) {
        setIsLoading(false)
        return
      }
      try {
        const [data, shifts] = await Promise.all([
          operationsRepository.getHistory(rangeStart, toExclusive),
          shiftsRepository.getHistory(rangeStart, toExclusive),
        ])
        if (isMounted) {
          setOperations(data.map(mapOperation))
          setHistoryShifts(shifts)
        }
      } catch (requestError) {
        console.error(requestError)
        if (isMounted) setError('Не удалось загрузить историю')
      } finally {
        if (isMounted) setIsLoading(false)
      }
    }
    void loadOperations()
    return () => { isMounted = false }
  }, [rangeEnd, rangeStart])

  useEffect(() => {
    setExpandedBlocks(new Set())
    setActionOperation(null)
  }, [selectedDayKey])

  useEffect(() => {
    if (!calendarOpen) return
    const scrollY = window.scrollY
    const previousOverflow = document.body.style.overflow
    const previousPosition = document.body.style.position
    const previousTop = document.body.style.top
    const previousWidth = document.body.style.width
    document.body.style.overflow = 'hidden'
    document.body.style.position = 'fixed'
    document.body.style.top = `-${scrollY}px`
    document.body.style.width = '100%'
    return () => {
      document.body.style.overflow = previousOverflow
      document.body.style.position = previousPosition
      document.body.style.top = previousTop
      document.body.style.width = previousWidth
      window.scrollTo({ top: calendarSelectionRef.current ? 0 : scrollY, behavior: 'auto' })
      calendarSelectionRef.current = false
    }
  }, [calendarOpen])

  useEffect(() => {
    if (selectedDayKey || !listReturnRef.current) return
    const target = listReturnRef.current
    listReturnRef.current = null
    const frame = requestAnimationFrame(() => {
      if (target.alignDay) {
        const day = document.querySelector<HTMLElement>(`[data-history-day="${target.dayKey}"]`)
        if (day) {
          window.scrollTo({ top: Math.max(0, day.getBoundingClientRect().top + window.scrollY - 12), behavior: 'auto' })
          return
        }
      }
      window.scrollTo({ top: target.scrollY, behavior: 'auto' })
    })
    return () => cancelAnimationFrame(frame)
  }, [selectedDayKey])

  const days = useMemo(() => {
    const grouped = new Map<string, HistoryOperation[]>()
    operations.forEach((operation) => {
      const key = dateKey(operation.createdAt)
      grouped.set(key, [...(grouped.get(key) ?? []), operation])
    })
    const shifts = historyShifts.map(mapHistoryShift)
    const values = []
    for (let day = rangeEnd; day >= rangeStart; day = addDays(day, -1)) {
      const key = dateKey(day)
      const dayOperations = grouped.get(key) ?? []
      const dayShifts = shifts.filter((shift) => shiftOverlapsDay(shift, day))
      const outsideOperations = dayOperations.filter((operation) => !operation.shiftId)
      const hasPurchases = dayOperations.some((operation) => operation.type === 'Purchase')
      const hasSales = dayOperations.some((operation) => operation.type === 'Sale')
      const hasShiftOpenedOnDay = dayShifts.some((shift) => dateKey(shift.openedAt) === key)
      const hasContinuedShiftClosedOnDay = dayShifts.some((shift) => shift.openedAt < day && shift.closedAt && dateKey(shift.closedAt) === key)
      values.push({
        key,
        date: day,
        operations: dayOperations,
        shifts: dayShifts,
        outsideOperations,
        tone: hasPurchases && hasSales ? 'mixed' : hasPurchases ? 'purchase' : hasSales ? 'sale' : 'neutral',
        noNewShiftAfterContinuation: hasContinuedShiftClosedOnDay && !hasShiftOpenedOnDay,
        purchases: getProductBreakdown(dayOperations, 'Purchase'),
        sales: getProductBreakdown(dayOperations, 'Sale'),
        spent: dayOperations.filter((operation) => operation.type === 'Purchase').reduce((sum, operation) => roundMoney(sum + operationAmount(operation)), 0),
        received: dayOperations.filter((operation) => operation.type === 'Sale').reduce((sum, operation) => roundMoney(sum + operationAmount(operation)), 0),
      })
    }
    return values
  }, [historyShifts, operations, rangeEnd, rangeStart])

  const selectedOperations = useMemo(() => {
    if (!selectedDayKey) return []
    const values = operations.filter((operation) => dateKey(operation.createdAt) === selectedDayKey)
    return values.sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
  }, [operations, selectedDayKey])

  const selectedShiftGroups = useMemo(() => {
    const groups = new Map<string, { shift: NonNullable<HistoryOperation['shift']>; operations: HistoryOperation[] }>()
    if (selectedDayKey) {
      const selectedDay = parseDateKey(selectedDayKey)
      historyShifts.map(mapHistoryShift).filter((shift) => shiftOverlapsDay(shift, selectedDay)).forEach((shift) => {
        groups.set(shift.id, { shift, operations: [] })
      })
    }
    selectedOperations.forEach((operation) => {
      if (!operation.shift) return
      const current = groups.get(operation.shift.id)
      if (current) current.operations.push(operation)
      else groups.set(operation.shift.id, { shift: operation.shift, operations: [operation] })
    })
    return [...groups.values()].sort((left, right) => right.shift.openedAt.getTime() - left.shift.openedAt.getTime())
  }, [historyShifts, selectedDayKey, selectedOperations])

  const outsideShiftOperations = useMemo(
    () => selectedOperations.filter((operation) => !operation.shiftId),
    [selectedOperations],
  )

  const activityDayKeys = useMemo(
    () => new Set(days.filter((day) => day.operations.length > 0 || day.shifts.length > 0).map((day) => day.key)),
    [days],
  )

  const calendarDays = useMemo(() => {
    const year = calendarMonth.getFullYear()
    const month = calendarMonth.getMonth()
    const leadingEmptyDays = (new Date(year, month, 1).getDay() + 6) % 7
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    return [
      ...Array.from({ length: leadingEmptyDays }, () => null),
      ...Array.from({ length: daysInMonth }, (_, index) => new Date(year, month, index + 1)),
    ]
  }, [calendarMonth])

  const openDay = (key: string, alignDay = false) => {
    listReturnRef.current = { dayKey: key, scrollY: window.scrollY, alignDay }
    setSelectedDayKey(key)
  }

  const openCalendar = () => {
    const visibleDate = selectedDayKey ? parseDateKey(selectedDayKey) : rangeEnd
    calendarSelectionRef.current = false
    setCalendarMonth(new Date(visibleDate.getFullYear(), visibleDate.getMonth(), 1))
    setCalendarOpen(true)
  }

  const selectCalendarDay = (value: Date) => {
    const selectedDate = startOfDay(value)
    if (selectedDate < rangeStart || selectedDate > rangeEnd) {
      setRangeStart(addDays(selectedDate, -29))
      setRangeEnd(selectedDate)
      setIsLoading(true)
    }
    calendarSelectionRef.current = true
    openDay(dateKey(selectedDate), true)
    setCalendarOpen(false)
  }

  const toggleBlock = (key: string) => {
    setExpandedBlocks((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const handleScrollSafeTapStart = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType !== 'touch') return
    scrollSafeTapRef.current = {
      control: event.currentTarget,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    }
  }

  const handleScrollSafeTapMove = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = scrollSafeTapRef.current
    if (!gesture || gesture.pointerId !== event.pointerId || gesture.control !== event.currentTarget) return
    if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) > 8) gesture.moved = true
  }

  const finishScrollSafeTap = (event: ReactPointerEvent<HTMLElement>, action?: () => void) => {
    const gesture = scrollSafeTapRef.current
    if (!gesture || gesture.pointerId !== event.pointerId || gesture.control !== event.currentTarget) return
    scrollSafeTapRef.current = null
    lastTouchToggleRef.current = { control: event.currentTarget, at: performance.now() }
    if (!gesture.moved) action?.()
  }

  const scrollSafeToggleProps = (action: () => void) => ({
    onPointerDown: handleScrollSafeTapStart,
    onPointerMove: handleScrollSafeTapMove,
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => finishScrollSafeTap(event, action),
    onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => finishScrollSafeTap(event),
    onClick: (event: ReactMouseEvent<HTMLElement>) => {
      const lastTouch = lastTouchToggleRef.current
      if (lastTouch?.control === event.currentTarget && performance.now() - lastTouch.at < 800) {
        event.preventDefault()
        lastTouchToggleRef.current = null
        return
      }
      lastTouchToggleRef.current = null
      action()
    },
  })

  const deleteOperation = async () => {
    if (!deletionOperation || isDeleting) return
    setIsDeleting(true)
    setDeleteError(null)
    try {
      const shiftId = await operationsRepository.delete(deletionOperation.id)
      const closedShiftId = deletionOperation.shift?.closedAt ? shiftId : null
      setOperations((current) => current
        .filter((operation) => operation.id !== deletionOperation.id)
        .map((operation) => operation.shift?.id === closedShiftId
          ? { ...operation, shift: { ...operation.shift, isEdited: true } }
          : operation))
      if (closedShiftId) {
        setHistoryShifts((current) => current.map((shift) => shift.id === closedShiftId
          ? { ...shift, is_edited: true }
          : shift))
      }
      setDeletionOperation(null)
    } catch (requestError) {
      setDeleteError(getErrorMessage(requestError))
    } finally {
      setIsDeleting(false)
    }
  }

  const operationCard = (operation: HistoryOperation) => (
    <article className={`history-card operation-card operation-card-${operation.type.toLowerCase()}`} key={operation.id}>
      <div className="history-card-header">
        <span className={`history-operation-type history-operation-${operation.type.toLowerCase()}`}>{operation.type === 'Purchase' ? '↓ Приемка' : '↑ Продажа'}</span>
        <span className="history-operation-separator" aria-hidden="true">·</span>
        <time dateTime={operation.createdAt.toISOString()}>{operation.createdAt.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</time>
        {operation.isEdited && <span className="edited-badge">Изменено</span>}
        <button type="button" className="history-menu-button" aria-label={`Действия операции ${operation.clientName}`} onClick={() => { setDeleteError(null); setActionOperation(operation) }}>⋮</button>
      </div>
      {actionOperation?.id === operation.id && <><button type="button" className="history-menu-dismiss" aria-label="Закрыть меню" onClick={() => setActionOperation(null)} /><div className="history-context-menu" role="menu"><button type="button" role="menuitem" onClick={() => onEdit(operation.id, selectedDayKey ?? dateKey(operation.createdAt))}>Редактировать</button><button type="button" role="menuitem" className="history-delete-action" onClick={() => { setDeletionOperation(operation); setActionOperation(null) }}>Удалить</button></div></>}
      {operation.clientId ? <button type="button" className="history-client history-client-link" onClick={() => onOpenClient(operation.clientId!, selectedDayKey ?? dateKey(operation.createdAt))}>{operation.clientName} <span aria-hidden="true">›</span></button> : <div className="history-unknown-client"><strong className="history-client">{operation.clientName}</strong>{operation.clientName !== 'Имя не указано' && <button type="button" onClick={() => onAddClient(operation.id, operation.clientName, selectedDayKey ?? dateKey(operation.createdAt))}>+ Добавить в клиенты</button>}</div>}
      <div className="history-items">{operation.items.map((item, index) => <div className="history-item" key={`${operation.id}-${index}`}><span className="history-item-details"><strong>{item.productName}</strong><span>{formatWeight(item.netWeight)} · <span className="money-nowrap">{formatMoney(item.price, currency)}/кг</span></span>{item.tareSummary && <small>{item.tareSummary}</small>}</span><strong className="history-item-amount">{formatMoney(item.amount, currency)}</strong></div>)}</div>
      {operation.items.length > 1 && <div className="history-operation-total"><span>Итого</span><strong>{formatMoney(operationAmount(operation), currency)}</strong></div>}
    </article>
  )

  const historyBlock = (
    key: string,
    title: string,
    blockOperations: HistoryOperation[],
    subtitle?: string,
    isEdited = false,
  ) => {
    const expanded = expandedBlocks.has(key)
    const purchases = getProductBreakdown(blockOperations, 'Purchase')
    const sales = getProductBreakdown(blockOperations, 'Sale')
    const purchaseCount = blockOperations.filter((operation) => operation.type === 'Purchase').length
    const saleCount = blockOperations.filter((operation) => operation.type === 'Sale').length
    const spent = blockOperations.filter((operation) => operation.type === 'Purchase').reduce((sum, operation) => roundMoney(sum + operationAmount(operation)), 0)
    const received = blockOperations.filter((operation) => operation.type === 'Sale').reduce((sum, operation) => roundMoney(sum + operationAmount(operation)), 0)
    const toggle = () => toggleBlock(key)

    return <section className={`history-block ${key === 'outside' ? 'history-outside-section' : 'history-shift-section'}`} key={key}>
      <button
        type="button"
        className="history-block-toggle"
        aria-expanded={blockOperations.length > 0 ? expanded : undefined}
        disabled={blockOperations.length === 0}
        {...scrollSafeToggleProps(toggle)}
      >
        <span className="history-block-toggle-main">
          <span className="history-block-title"><strong>{title}</strong>{isEdited && <span className="edited-badge">Изменено</span>}</span>
          <span className="history-block-counts">Приемка {purchaseCount} <i aria-hidden="true">·</i> Продажа {saleCount}</span>
        </span>
        {subtitle && <span className="history-block-subtitle">{subtitle}</span>}
        {blockOperations.length > 0 && <span className="history-block-chevron" aria-hidden="true">{expanded ? '↑' : '↓'}</span>}
      </button>

      <div className="history-shift-summary">
        {purchases.length > 0 && <div className="history-day-breakdown operation-summary operation-summary-purchase"><b>Принято</b>{purchases.map(([name, weight]) => <span key={name}>{name} <strong>{formatWeight(weight)}</strong></span>)}<span className="history-day-financial-total">Сумма закупки <strong>{formatMoney(spent, currency)}</strong></span></div>}
        {sales.length > 0 && <div className="history-day-breakdown operation-summary operation-summary-sale"><b>Продано</b>{sales.map(([name, weight]) => <span key={name}>{name} <strong>{formatWeight(weight)}</strong></span>)}<span className="history-day-financial-total">Сумма продажи <strong>{formatMoney(received, currency)}</strong></span></div>}
        {blockOperations.length === 0 && <p className="history-block-empty">Операций нет</p>}
      </div>

      {blockOperations.length > 0 && <button type="button" className="history-operations-toggle" aria-expanded={expanded} {...scrollSafeToggleProps(toggle)}>{expanded ? `Скрыть ${formatOperationCount(blockOperations.length)} ↑` : `Показать ${formatOperationCount(blockOperations.length)} ↓`}</button>}
      {expanded && <div className="history-list">{blockOperations.map(operationCard)}</div>}
    </section>
  }

  return (
    <main className="history-page">
      <PageHeader
        className={selectedDayKey && activeTab === 'operations' ? 'history-header history-detail-header' : 'history-header'}
        title={selectedDayKey && activeTab === 'operations' ? formatDayTitle(parseDateKey(selectedDayKey)) : 'История'}
        onBack={selectedDayKey && activeTab === 'operations' ? () => setSelectedDayKey(null) : undefined}
      />

      <div className="history-tabs" role="tablist" aria-label="Раздел истории">
        <button type="button" role="tab" aria-selected={activeTab === 'operations'} className={activeTab === 'operations' ? 'active' : ''} onClick={() => setActiveTab('operations')}>Операции</button>
        <button type="button" role="tab" aria-selected={activeTab === 'debts'} className={activeTab === 'debts' ? 'active' : ''} onClick={() => { listReturnRef.current = null; setSelectedDayKey(null); setCalendarOpen(false); setActiveTab('debts') }}>Долги</button>
      </div>

      {activeTab === 'debts' ? <section className="history-coming-soon"><h2>Долги</h2><p>Скоро здесь будет история долгов по деньгам и таре.</p></section> : <>
        {!selectedDayKey && <div className="history-root-actions"><button type="button" className="history-calendar-trigger" onClick={openCalendar}><span aria-hidden="true">▣</span> Выбрать дату</button></div>}

        {isLoading && <p>Загрузка...</p>}
        {!isLoading && !isSupabaseConfigured && <p>Supabase не настроен</p>}
        {error && <p role="alert">{error}</p>}

        {!isLoading && isSupabaseConfigured && !error && !selectedDayKey && <div className="history-days">
          {days.map((day) => <button type="button" className={`history-day-card history-day-card-${day.tone}`} data-history-day={day.key} key={day.key} {...scrollSafeToggleProps(() => openDay(day.key))}>
            <header><strong>{formatDayTitle(day.date)}</strong><span>Подробнее ›</span></header>
            <div className="history-day-status">
              {day.shifts.length === 0 && <span>Смен не было</span>}
              {day.shifts.map((shift) => <span key={shift.id}>{formatShiftDaySubtitle(shift, day.date)}</span>)}
              {day.outsideOperations.length > 0 && <strong>Вне смены · {formatOperationCount(day.outsideOperations.length)}</strong>}
              {day.operations.length === 0 && <span>{day.shifts.length > 0 ? 'Операций за день: 0' : 'Операций нет'}</span>}
              {day.noNewShiftAfterContinuation && <span>Новая смена не открывалась</span>}
            </div>
            {day.purchases.length > 0 && <div className="history-day-breakdown operation-summary operation-summary-purchase"><b>Принято</b>{day.purchases.map(([name, weight]) => <span key={name}>{name} <strong>{formatWeight(weight)}</strong></span>)}<span className="history-day-financial-total">Сумма закупки <strong>{formatMoney(day.spent, currency)}</strong></span></div>}
            {day.sales.length > 0 && <div className="history-day-breakdown operation-summary operation-summary-sale"><b>Продано</b>{day.sales.map(([name, weight]) => <span key={name}>{name} <strong>{formatWeight(weight)}</strong></span>)}<span className="history-day-financial-total">Сумма продажи <strong>{formatMoney(day.received, currency)}</strong></span></div>}
          </button>)}
        </div>}

        {!isLoading && isSupabaseConfigured && !error && selectedDayKey && <section className="history-day-detail">
          {selectedShiftGroups.length === 0 && <p className="history-day-state">Смен не было</p>}
          {selectedShiftGroups.map(({ shift, operations: shiftOperations }) => historyBlock(`shift:${shift.id}`, 'Смена', shiftOperations, formatShiftDaySubtitle(shift, parseDateKey(selectedDayKey)), shift.isEdited))}
          {outsideShiftOperations.length > 0 && historyBlock('outside', 'Вне смены', outsideShiftOperations)}
          {selectedOperations.length === 0 && selectedShiftGroups.length === 0 && <p className="history-day-state">Операций нет</p>}
        </section>}
      </>}

      {calendarOpen && <div className="history-calendar-backdrop" onClick={() => setCalendarOpen(false)}><section className="history-calendar-bottom-sheet" role="dialog" aria-modal="true" aria-labelledby="history-calendar-title" onClick={(event) => event.stopPropagation()}>
        <header><h2 id="history-calendar-title">Выбрать дату</h2><button type="button" aria-label="Закрыть календарь" onClick={() => setCalendarOpen(false)}>×</button></header>
        <div className="history-calendar-month-nav"><button type="button" aria-label="Предыдущий месяц" onClick={() => setCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() - 1, 1))}>‹</button><strong>{calendarMonth.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })}</strong><button type="button" aria-label="Следующий месяц" onClick={() => setCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() + 1, 1))}>›</button></div>
        <div className="history-calendar-weekdays" aria-hidden="true">{['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((weekday) => <span key={weekday}>{weekday}</span>)}</div>
        <div className="history-calendar-grid">{calendarDays.map((day, index) => day ? <button type="button" className={selectedDayKey === dateKey(day) ? 'selected' : activityDayKeys.has(dateKey(day)) ? 'has-operations' : ''} aria-label={day.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })} key={dateKey(day)} onClick={() => selectCalendarDay(day)}>{day.getDate()}</button> : <span key={`empty-${index}`} />)}</div>
      </section></div>}

      {deletionOperation && <div className="history-sheet-backdrop" onClick={() => { if (!isDeleting) setDeletionOperation(null) }}><section className="history-sheet" role="dialog" aria-modal="true" aria-labelledby="delete-operation-title" onClick={(event) => event.stopPropagation()}><h2 id="delete-operation-title">Удалить операцию?</h2><strong>{deletionOperation.clientName}</strong>{deletionOperation.items.length === 1 ? <div><p>{deletionOperation.items[0].productName}</p><p>{formatWeight(deletionOperation.items[0].netWeight)} / {formatMoney(deletionOperation.items[0].amount, currency)}</p></div> : <p>{deletionOperation.items.length} товара</p>}<p>Это действие нельзя отменить.</p>{deleteError && <p role="alert">{deleteError}</p>}<div className="history-sheet-actions"><button type="button" disabled={isDeleting} onClick={() => setDeletionOperation(null)}>Отмена</button><button type="button" className="history-delete-confirm" disabled={isDeleting} onClick={() => void deleteOperation()}>{isDeleting ? 'Удаление...' : 'Удалить'}</button></div></section></div>}
    </main>
  )
}

export default History
