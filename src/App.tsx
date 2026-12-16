import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { useAppIdentity } from './AppIdentity'
import Clients from './Clients'
import ClientTagChips from './ClientTagChips'
import History from './History'
import PageHeader from './PageHeader'
import ReferenceData from './ReferenceData'
import Statistics from './Statistics'
import { formatPhoneDisplay } from './lib/phone'
import { formatDecimalInput, roundMoney, roundWeight } from './lib/operation-display'
import { isSupabaseConfigured } from './lib/supabase'
import { containerTypesRepository } from './repositories/container-types.repository'
import {
  operationsRepository,
  type CreatePurchaseInput,
  type PurchaseItemInput,
} from './repositories/operations.repository'
import { ProductInUseError, productsRepository } from './repositories/products.repository'
import {
  shiftsRepository,
  type Shift,
  type ShiftDashboard,
  type ShiftDirectionSummary,
  type ShiftReminder,
} from './repositories/shifts.repository'
import { clientsRepository } from './repositories/clients.repository'
import { clientTagsRepository } from './repositories/client-tags.repository'
import { activityRepository } from './repositories/activity.repository'
import { mapClientTags, type ClientTag } from './types/client-tag'
import type { Client } from './types/client'
import type { ContainerType } from './types/container'
import type { Product } from './types/product'
import { CURRENCY_OPTIONS, type Currency } from './types/currency'

type OperationMode = 'purchase' | 'sale'
type PrimaryScreen = 'home' | 'clients' | 'history' | 'more'
type Screen = PrimaryScreen | 'intake' | 'statistics' | 'references' | 'settings' | 'coming-soon'
type OperationRevealTarget = { type: 'product' | 'weighing'; id: number }
type OperationValidationTarget = {
  itemId: number
  weighingId?: number
  tareId?: number
  field: 'product' | 'price' | 'container' | 'gross-weight' | 'container-count' | 'net-weight'
}

type ComingSoonFeature = {
  title: string
  description: string
  bullets: string[]
}

const comingSoonFeatures: ComingSoonFeature[] = [
  {
    title: 'Точки приёмки',
    description: 'Контроль нескольких точек, сотрудников, объёмов и расходов.',
    bullets: ['Несколько точек', 'Ограниченный доступ сотрудникам', 'Объёмы и расходы по каждой точке', 'Контроль владельцем'],
  },
  {
    title: 'Цены рядом',
    description: 'Актуальные закупочные цены по товарам и населённым пунктам.',
    bullets: ['Товар', 'Текущий диапазон цен', 'Населённый пункт или точка', 'Время обновления'],
  },
  {
    title: 'Расширенная аналитика',
    description: 'Прибыль, динамика цен, сравнение периодов и ключевые показатели.',
    bullets: ['Сравнение периодов', 'Средние закупочные цены', 'Динамика', 'Топ товаров и клиентов', 'Расширенные business-показатели'],
  },
]

const positionOperationTarget = (element: HTMLElement, topGap = 8) => {
  const visibleTop = (window.visualViewport?.offsetTop ?? 0) + topGap
  const offset = element.getBoundingClientRect().top - visibleTop
  if (Math.abs(offset) > 2) window.scrollBy(0, offset)
}

function BottomNav({ active, onNavigate, onPurchase }: {
  active: PrimaryScreen | 'intake'
  onNavigate: (screen: PrimaryScreen) => void
  onPurchase: () => void
}) {
  return (
    <nav className="bottom-nav" aria-label="Основная навигация">
      <button type="button" className={active === 'home' ? 'active' : ''} aria-current={active === 'home' ? 'page' : undefined} onClick={() => onNavigate('home')}><span aria-hidden="true">⌂</span><small>Главная</small></button>
      <button type="button" className={active === 'clients' ? 'active' : ''} aria-current={active === 'clients' ? 'page' : undefined} onClick={() => onNavigate('clients')}><span aria-hidden="true">◎</span><small>Клиенты</small></button>
      <button type="button" className="bottom-nav-primary" aria-current={active === 'intake' ? 'page' : undefined} onClick={() => { if (active !== 'intake') onPurchase() }}><span aria-hidden="true">+</span><small>Приемка</small></button>
      <button type="button" className={active === 'history' ? 'active' : ''} aria-current={active === 'history' ? 'page' : undefined} onClick={() => onNavigate('history')}><span aria-hidden="true">≡</span><small>История</small></button>
      <button type="button" className={active === 'more' ? 'active' : ''} aria-current={active === 'more' ? 'page' : undefined} onClick={() => onNavigate('more')}><span aria-hidden="true">•••</span><small>Ещё</small></button>
    </nav>
  )
}

function ShiftDirectionBlock({ title, moneyLabel, summary, tone }: {
  title: string
  moneyLabel: string
  summary: ShiftDirectionSummary
  tone: OperationMode
}) {
  const { currency } = useAppIdentity()
  if (summary.products.length === 0 && summary.amount === 0) return null
  return (
    <div className={`shift-direction-block operation-summary operation-summary-${tone}`}>
      <h3>{title}</h3>
      {summary.products.map((product) => <p key={product.productId}><span>{product.name}</span><strong>{formatWeight(product.weight)}</strong></p>)}
      <p className="shift-money-total"><span>{moneyLabel}</span><strong>{formatMoney(summary.amount, currency)}</strong></p>
    </div>
  )
}

function ShiftSummaryContent({ dashboard }: { dashboard: ShiftDashboard }) {
  return (
    <div className="shift-summary-content">
      <ShiftDirectionBlock title="Приемка" moneyLabel="Потрачено" summary={dashboard.purchase} tone="purchase" />
      <ShiftDirectionBlock title="Продажа" moneyLabel="Получено" summary={dashboard.sale} tone="sale" />
      <p className="shift-operation-count">Операций: <strong>{dashboard.operationCount}</strong></p>
    </div>
  )
}

const formatShiftCloseInterval = (openedAt: string, closedAt: Date) => {
  const opened = new Date(openedAt)
  const sameDay = opened.toLocaleDateString('ru-RU') === closedAt.toLocaleDateString('ru-RU')
  const time = (date: Date) => date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  if (sameDay) {
    return `${opened.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })} · ${time(opened)}–${time(closedAt)}`
  }
  const dateTime = (date: Date) => `${date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })} ${time(date)}`
  return `${dateTime(opened)} — ${dateTime(closedAt)}`
}

function HomeScreen({ activeShift, shiftRefreshVersion, isShiftBusy, shiftError, onOpenOperation, onOpenShift, onCloseShift, onOpenShiftOperation, onOpenClient }: {
  activeShift: Shift | null
  shiftRefreshVersion: number
  isShiftBusy: boolean
  shiftError: string | null
  onOpenOperation: (mode: OperationMode) => void
  onOpenShift: () => void
  onCloseShift: (closingNote: string) => Promise<boolean>
  onOpenShiftOperation: (operationId: string) => void
  onOpenClient: (clientId: string) => void
}) {
  const identity = useAppIdentity()
  const [accountSheetOpen, setAccountSheetOpen] = useState(false)
  const [dashboard, setDashboard] = useState<ShiftDashboard | null>(() => activeShift ? shiftsRepository.getCachedDashboard(activeShift.id) : null)
  const [dashboardError, setDashboardError] = useState<string | null>(null)
  const [isDashboardLoading, setIsDashboardLoading] = useState(false)
  const [dashboardRetry, setDashboardRetry] = useState(0)
  const [closeSheetOpen, setCloseSheetOpen] = useState(false)
  const [closingNote, setClosingNote] = useState('')
  const [reminder, setReminder] = useState<ShiftReminder | null>(() => activeShift ? shiftsRepository.getCachedReminder(activeShift.id) : null)
  const [reminderError, setReminderError] = useState<string | null>(null)

  useEffect(() => {
    if (!activeShift) {
      setDashboard(null)
      setReminder(null)
      setDashboardError(null)
      return
    }
    let active = true
    const cachedDashboard = shiftsRepository.getCachedDashboard(activeShift.id)
    if (cachedDashboard) setDashboard(cachedDashboard)
    setIsDashboardLoading(!cachedDashboard)
    setDashboardError(null)
    setReminderError(null)
    void shiftsRepository.getDashboard(activeShift.id, shiftRefreshVersion)
      .then((loadedDashboard) => { if (active) setDashboard(loadedDashboard) })
      .catch((error) => { if (active) setDashboardError(getErrorMessage(error, 'Не удалось загрузить итоги смены')) })
      .finally(() => { if (active) setIsDashboardLoading(false) })
    void shiftsRepository.getPendingReminder(activeShift)
      .then((pendingReminder) => { if (active) setReminder(pendingReminder) })
      .catch(() => { if (active) setReminderError('Не удалось загрузить напоминание') })
    return () => { active = false }
  }, [activeShift, dashboardRetry, shiftRefreshVersion])

  const acknowledgeReminder = async () => {
    if (!reminder) return
    setReminderError(null)
    try {
      await shiftsRepository.acknowledgeReminder(reminder.shiftId)
      setReminder(null)
    } catch (error) {
      setReminderError(getErrorMessage(error, 'Не удалось закрыть напоминание'))
    }
  }

  const confirmClose = async () => {
    if (await onCloseShift(closingNote)) {
      setCloseSheetOpen(false)
      setClosingNote('')
    }
  }

  const openedAt = activeShift ? new Date(activeShift.opened_at) : null
  const today = new Date()
  const openedToday = openedAt?.toLocaleDateString('ru-RU') === today.toLocaleDateString('ru-RU')
  const shiftStatus = openedAt
    ? openedToday
      ? `Смена открыта · ${openedAt.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`
      : `Смена открыта с ${openedAt.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })} · ${openedAt.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`
    : 'Смена не открыта'

  return (
    <main className="shell-page home-page">
      <PageHeader title="Главная" actions={<button type="button" className="account-context-trigger" onClick={() => setAccountSheetOpen(true)}>{identity.displayName} · Основной <span aria-hidden="true">⌄</span></button>} />
      <section className="dashboard-card workday-preview">
        <div><h2>{activeShift ? `Сегодня, ${today.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}` : 'Рабочий день'}</h2><p>{shiftStatus}</p>{shiftError && <small role="alert">{shiftError}</small>}</div>
        <button type="button" disabled={isShiftBusy || Boolean(activeShift && !dashboard)} onClick={activeShift ? () => setCloseSheetOpen(true) : onOpenShift}>{isShiftBusy || (activeShift && isDashboardLoading) ? 'Подождите...' : activeShift ? 'Закрыть смену' : 'Открыть смену'}</button>
      </section>
      <section className="dashboard-section">
        <h2>Быстрые действия</h2>
        <div className="quick-actions"><button type="button" className="purchase-action" onClick={() => onOpenOperation('purchase')}>↓ Приемка</button><button type="button" className="sale-action" onClick={() => onOpenOperation('sale')}>↑ Продажа</button></div>
      </section>
      {activeShift && (
        <>
          <section className="dashboard-card shift-dashboard-card">
            <h2>Итоги смены</h2>
            {isDashboardLoading && !dashboard && <p className="placeholder-note">Загрузка...</p>}
            {dashboardError && <div className="shift-dashboard-error"><p className="inline-error" role="alert">{dashboardError}</p><button type="button" onClick={() => setDashboardRetry((current) => current + 1)}>Повторить</button></div>}
            {dashboard && <ShiftSummaryContent dashboard={dashboard} />}
          </section>
          <section className="dashboard-section shift-recent-section">
            <h2>Последние операции</h2>
            {dashboard?.recentOperations.length ? dashboard.recentOperations.map((operation) => (
              <article className={`shift-operation-row operation-card operation-card-${operation.type.toLowerCase()}`} key={operation.id}>
                <header><strong>{operation.type === 'Purchase' ? '↓ Приемка' : '↑ Продажа'}</strong><time>{new Date(operation.createdAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</time></header>
                {operation.clientId ? <button type="button" className="shift-client-link" onClick={() => onOpenClient(operation.clientId!)}>{operation.clientName} <span aria-hidden="true">›</span></button> : <p className="shift-client-neutral">{operation.clientName}</p>}
                <div className="shift-operation-products">{operation.products.map((product, index) => <p key={`${product.productId}-${index}`}><strong>{product.name}</strong><span>{formatWeight(product.weight)} · <span className="money-nowrap">{formatMoney(product.price, identity.currency)}/кг</span></span></p>)}</div>
                <footer><strong>{operation.products.length > 1 ? `Итого ${formatMoney(operation.amount, identity.currency)}` : formatMoney(operation.amount, identity.currency)}</strong><button type="button" aria-label={`Редактировать операцию ${operation.clientName}`} onClick={() => onOpenShiftOperation(operation.id)}>✎</button></footer>
              </article>
            )) : !isDashboardLoading && <p className="placeholder-note">В смене пока нет операций.</p>}
          </section>
        </>
      )}
      {accountSheetOpen && (
        <div className="history-sheet-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAccountSheetOpen(false) }}>
          <section className="history-sheet account-sheet" role="dialog" aria-modal="true" aria-labelledby="account-sheet-title">
            <header><h2 id="account-sheet-title">Аккаунты</h2><button type="button" aria-label="Закрыть" onClick={() => setAccountSheetOpen(false)}>×</button></header>
            <div className="current-account-row"><span><strong>Основной</strong><small>{identity.displayName}</small></span><span>Текущий</span></div>
            <div className="other-accounts-preview"><h3>Другие точки</h3><p>Дополнительные точки и переключение между ними появятся позже.</p><span>Coming Soon</span></div>
          </section>
        </div>
      )}
      {closeSheetOpen && activeShift && dashboard && (
        <div className="history-sheet-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !isShiftBusy) setCloseSheetOpen(false) }}>
          <section className="history-sheet shift-close-sheet" role="dialog" aria-modal="true" aria-labelledby="shift-close-title">
            <header><div><h2 id="shift-close-title">Закрыть смену</h2><p>{formatShiftCloseInterval(activeShift.opened_at, new Date())}</p></div><button type="button" aria-label="Закрыть" disabled={isShiftBusy} onClick={() => setCloseSheetOpen(false)}>×</button></header>
            <ShiftSummaryContent dashboard={dashboard} />
            <label className="shift-reminder-field">Напоминание на следующую смену<textarea value={closingNote} onChange={(event) => setClosingNote(event.target.value)} rows={2} placeholder="Например, уточнить цену" /></label>
            <div className="history-sheet-actions"><button type="button" disabled={isShiftBusy} onClick={() => setCloseSheetOpen(false)}>Отмена</button><button type="button" className="danger-button" disabled={isShiftBusy} onClick={() => void confirmClose()}>{isShiftBusy ? 'Закрытие...' : 'Закрыть смену'}</button></div>
          </section>
        </div>
      )}
      {reminder && (
        <div className="history-sheet-backdrop" role="presentation">
          <section className="history-sheet shift-reminder-sheet" role="dialog" aria-modal="true" aria-labelledby="shift-reminder-title">
            <h2 id="shift-reminder-title">Напоминание с прошлой смены</h2>
            <p>{reminder.note}</p>
            {reminderError && <p className="inline-error" role="alert">{reminderError}</p>}
            <button type="button" onClick={() => void acknowledgeReminder()}>Понятно</button>
          </section>
        </div>
      )}
    </main>
  )
}

function MoreScreen({ onOpen, onComingSoon }: { onOpen: (screen: 'statistics' | 'references' | 'settings') => void; onComingSoon: (feature: ComingSoonFeature) => void }) {
  return (
    <main className="shell-page more-page">
      <PageHeader title="Ещё" />
      <section className="more-menu" aria-label="Разделы">
        <button type="button" onClick={() => onOpen('statistics')}><span><strong>Статистика</strong><small>Объёмы, деньги, операции и долги</small></span><span aria-hidden="true">›</span></button>
        <button type="button" onClick={() => onOpen('references')}><span><strong>Справочник</strong><small>Товары и типы тары</small></span><span aria-hidden="true">›</span></button>
        <button type="button" onClick={() => onOpen('settings')}><span><strong>Настройки</strong><small>Параметры приложения</small></span><span aria-hidden="true">›</span></button>
      </section>
      <section className="future-section"><h2>Будущие возможности</h2><div className="more-menu">{comingSoonFeatures.map((feature) => <button type="button" key={feature.title} onClick={() => onComingSoon(feature)}><span><span className="menu-title-row"><strong>{feature.title}</strong><em>Скоро</em></span><small>{feature.description}</small></span><span aria-hidden="true">›</span></button>)}</div></section>
    </main>
  )
}

function SettingsScreen({ onBack }: { onBack: () => void }) {
  const { currency, setCurrency } = useAppIdentity()
  const [isSavingCurrency, setIsSavingCurrency] = useState(false)
  const [currencyError, setCurrencyError] = useState<string | null>(null)

  const selectCurrency = async (nextCurrency: Currency) => {
    if (nextCurrency === currency || isSavingCurrency) return
    setIsSavingCurrency(true)
    setCurrencyError(null)
    try {
      await setCurrency(nextCurrency)
    } catch {
      setCurrencyError('Не удалось сохранить валюту')
    } finally {
      setIsSavingCurrency(false)
    }
  }

  return (
    <main className="shell-page settings-page">
      <PageHeader className="section-page-header" title="Настройки" onBack={onBack} />
      <section className="settings-list" aria-label="Настройки приложения">
        <div className="settings-row">
          <span>Валюта</span>
          <div className="currency-options" role="radiogroup" aria-label="Валюта">
            {CURRENCY_OPTIONS.map((option) => (
              <button
                type="button"
                role="radio"
                aria-checked={currency === option}
                className={currency === option ? 'selected' : ''}
                disabled={isSavingCurrency}
                key={option}
                onClick={() => void selectCurrency(option)}
              >
                {option}
              </button>
            ))}
          </div>
        </div>
        <div className="settings-row">
          <span className="settings-label-with-note">Тема <small>Скоро</small></span>
          <button type="button" className="settings-toggle" role="switch" aria-checked="false" aria-label="Тёмная тема" disabled><span /></button>
        </div>
      </section>
      {currencyError && <p className="inline-error" role="alert">{currencyError}</p>}
    </main>
  )
}

function PlaceholderScreen({ title, description, bullets, onBack }: { title: string; description: string; bullets?: string[]; onBack: () => void }) {
  return <main className="shell-page placeholder-page"><PageHeader title={title} onBack={onBack} /><section className="dashboard-card"><p>{description}</p>{bullets && <ul>{bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}</ul>}<p className="placeholder-note">Раздел будет подключён на следующем этапе разработки.</p></section></main>
}

type TareRow = {
  id: number
  containerTypeId: string
  customContainerName: string
  customContainerWeight: string
  containerCount: string
}

type Weighing = TareRow & {
  grossWeight: string
  additionalTares: TareRow[]
}

type ProductItem = {
  id: number
  productId: string
  price: string
  weighings: Weighing[]
}

const createInitialWeighing = (id: number, containerTypeId = ''): Weighing => ({
  id,
  containerTypeId,
  customContainerName: '',
  customContainerWeight: '',
  containerCount: '',
  grossWeight: '',
  additionalTares: [],
})

const createProductItem = (
  id: number,
  weighingId: number,
  productId = '',
  containerTypeId = '',
): ProductItem => ({
  id,
  productId,
  price: '',
  weighings: [createInitialWeighing(weighingId, containerTypeId)],
})

const formatCompactNumber = (value: number, maximumFractionDigits: number) =>
  value.toLocaleString('ru-RU', {
    maximumFractionDigits,
  })

const formatWeight = (value: number) => `${formatCompactNumber(value, 3)} кг`
const formatMoney = (value: number, currency: Currency) => `${formatCompactNumber(value, 2)} ${currency}`
const normalizeReferenceName = (name: string) => name.trim().toLocaleLowerCase('ru-RU')
const parseDecimalInput = (value: string) => Number(value.replace(',', '.'))

const getTareRows = (weighing: Weighing): TareRow[] => [weighing, ...weighing.additionalTares]

const getTareRowWeight = (tare: TareRow, containerTypes: ContainerType[]) => {
  const container = containerTypes.find((containerType) => containerType.id === tare.containerTypeId)
  const count = Number(tare.containerCount) || 0
  const customWeight = parseDecimalInput(tare.customContainerWeight) || 0
  return (container?.weight ?? customWeight) * count
}

const getWeighingNetWeight = (weighing: Weighing, containerTypes: ContainerType[]) => {
  const grossWeight = parseDecimalInput(weighing.grossWeight) || 0
  const tareWeight = getTareRows(weighing).reduce(
    (total, tare) => total + getTareRowWeight(tare, containerTypes),
    0,
  )
  return weighing.grossWeight === '' ? 0 : roundWeight(grossWeight - tareWeight)
}

const getProductItemSummary = (item: ProductItem, containerTypes: ContainerType[]) => {
  const netWeight = item.weighings.reduce(
    (total, weighing) => roundWeight(total + getWeighingNetWeight(weighing, containerTypes)),
    0,
  )
  const tareCounts = item.weighings.reduce<Map<string, { label: string; count: number }>>((counts, weighing) => {
    if (!weighing.grossWeight.trim()) return counts
    getTareRows(weighing).forEach((tare) => {
      const count = Number(tare.containerCount) || 0
      const container = containerTypes.find((candidate) => candidate.id === tare.containerTypeId)
      const customWeight = parseDecimalInput(tare.customContainerWeight)
      const label = container?.name ?? (tare.customContainerName.trim() || (customWeight > 0 ? `Своя тара · ${formatWeight(customWeight)}` : ''))
      if (count <= 0 || !label) return
      const key = container ? `type:${container.id}` : `custom:${normalizeReferenceName(label)}:${customWeight}`
      const current = counts.get(key)
      counts.set(key, { label, count: (current?.count ?? 0) + count })
    })
    return counts
  }, new Map())
  return {
    id: item.id,
    netWeight,
    amount: roundMoney(netWeight * (parseDecimalInput(item.price) || 0)),
    tareCounts,
  }
}

const formatTareSummary = (
  tareCounts: Map<string, { label: string; count: number }>,
  includeUnit = true,
) =>
  [...tareCounts.entries()]
    .map(([, { label, count }]) => {
      return `${label} — ${formatCompactNumber(count, 0)}${includeUnit ? ' шт.' : ''}`
    })
    .join('\n')

const getErrorMessage = (error: unknown, fallback: string) => {
  if (error instanceof Error) {
    return error.message
  }
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String(error.message)
  }
  return fallback
}

const normalizePurchase = (
  input: Pick<CreatePurchaseInput, 'type' | 'client_id' | 'client_name' | 'items'>,
) =>
  JSON.stringify({
    type: input.type,
    client_id: input.client_id,
    client_name: input.client_name,
    items: input.items
      .map((item) =>
        JSON.stringify({
          product_id: item.product_id,
          price: item.price,
          measurements: item.measurements
            .map((measurement) =>
              JSON.stringify({
                container_type_id: measurement.container_type_id,
                custom_container_weight: measurement.custom_container_weight,
                custom_container_name: measurement.custom_container_name,
                container_count: measurement.container_count,
                gross_weight: measurement.gross_weight,
                additional_tares: measurement.additional_tares,
              }),
            )
            .sort(),
        }),
      )
      .sort(),
  })

function App() {
  const identity = useAppIdentity()
  const [operationMode, setOperationMode] = useState<OperationMode>('purchase')
  const [screen, setScreen] = useState<Screen>('home')
  const [operationReturnScreen, setOperationReturnScreen] = useState<PrimaryScreen>('home')
  const [operationReturnClientId, setOperationReturnClientId] = useState<string | null>(null)
  const [operationReturnClientToList, setOperationReturnClientToList] = useState(false)
  const [activeShift, setActiveShift] = useState<Shift | null>(null)
  const [isShiftBusy, setIsShiftBusy] = useState(true)
  const [shiftError, setShiftError] = useState<string | null>(null)
  const [shiftRefreshVersion, setShiftRefreshVersion] = useState(0)
  const [outsideShift, setOutsideShift] = useState(false)
  const [clientsReturnScreen, setClientsReturnScreen] = useState<'home' | 'intake' | 'history'>('home')
  const [clientsTopLevel, setClientsTopLevel] = useState(true)
  const [historyTopLevel, setHistoryTopLevel] = useState(true)
  const [historyClientLink, setHistoryClientLink] = useState<{ operationId: string; clientName: string; dayKey: string } | null>(null)
  const [historyFocusDay, setHistoryFocusDay] = useState<string | null>(null)
  const [comingSoonFeature, setComingSoonFeature] = useState<ComingSoonFeature | null>(null)
  const [futureToast, setFutureToast] = useState<string | null>(null)
  const [clientSelectionMode, setClientSelectionMode] = useState(false)
  const [initialClientId, setInitialClientId] = useState<string | null>(null)
  const [client, setClient] = useState('')
  const [isOperationInputMode, setIsOperationInputMode] = useState(false)
  const [isKeyboardSaveVisible, setIsKeyboardSaveVisible] = useState(false)
  const operationInputModeCommittedRef = useRef(false)
  const operationInputLayoutCommitRef = useRef<(() => void) | null>(null)
  const [clients, setClients] = useState<Client[]>([])
  const [tagsByClientId, setTagsByClientId] = useState<Record<string, ClientTag[]>>({})
  const [clientSuggestionsOpen, setClientSuggestionsOpen] = useState(false)
  const [products, setProducts] = useState<Product[]>([])
  const [containerTypes, setContainerTypes] = useState<ContainerType[]>([])
  const [items, setItems] = useState<ProductItem[]>([])
  const [referenceError, setReferenceError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState<string | null>(null)
  const [saveSummary, setSaveSummary] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [validationTarget, setValidationTarget] = useState<OperationValidationTarget | null>(null)
  const [editingOperationId, setEditingOperationId] = useState<string | null>(null)
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null)
  const initialEditState = useRef<string | null>(null)
  const nextProductId = useRef(2)
  const nextWeighingId = useRef(2)
  const nextTareId = useRef(1)
  const referenceLoadStarted = useRef(false)
  const [referenceVersion, setReferenceVersion] = useState(0)
  const weighingInputRefs = useRef<Record<number, HTMLInputElement | null>>({})
  const productBlockRefs = useRef<Record<number, HTMLElement | null>>({})
  const weighingBlockRefs = useRef<Record<number, HTMLDivElement | null>>({})
  const pendingRevealRef = useRef<OperationRevealTarget | null>(null)
  const lastTouchActionRef = useRef<{ control: HTMLElement; at: number } | null>(null)
  const scrollSafeTapRef = useRef<{
    control: HTMLElement
    pointerId: number
    startX: number
    startY: number
    moved: boolean
  } | null>(null)
  const saveInFlightRef = useRef(false)
  const [focusWeighingId, setFocusWeighingId] = useState<number | null>(null)
  const [newProductForItemId, setNewProductForItemId] = useState<number | null>(null)
  const [newProductName, setNewProductName] = useState('')
  const [productSelectorError, setProductSelectorError] = useState<string | null>(null)
  const [productToast, setProductToast] = useState<string | null>(null)
  const [isProductSaving, setIsProductSaving] = useState(false)
  const [productSelectorItemId, setProductSelectorItemId] = useState<number | null>(null)
  const [productSearch, setProductSearch] = useState('')
  const [tareSelector, setTareSelector] = useState<{ itemId: number; weighingId: number; tareId: number | null } | null>(null)
  const [tareSearch, setTareSearch] = useState('')
  const [customTareFormOpen, setCustomTareFormOpen] = useState(false)
  const [newTareName, setNewTareName] = useState('')
  const [newTareWeight, setNewTareWeight] = useState('')
  const [tareFormError, setTareFormError] = useState<string | null>(null)
  const productCreateRef = useRef<HTMLDivElement | null>(null)
  const pickerScrollYRef = useRef(0)

  useLayoutEffect(() => {
    operationInputModeCommittedRef.current = isOperationInputMode
    if (isOperationInputMode) operationInputLayoutCommitRef.current?.()
  }, [isOperationInputMode])

  useEffect(() => {
    let active = true
    void shiftsRepository.getActiveShift()
      .then((shift) => { if (active) setActiveShift(shift) })
      .catch((error) => { if (active) setShiftError(getErrorMessage(error, 'Не удалось загрузить смену')) })
      .finally(() => { if (active) setIsShiftBusy(false) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (screen !== 'intake' || referenceLoadStarted.current) {
      return
    }

    if (!isSupabaseConfigured) {
      setReferenceError('Supabase не настроен')
      return
    }

    referenceLoadStarted.current = true

    const loadReferences = async () => {
      try {
        const [loadedProducts, loadedContainerTypes, loadedClients, loadedTags] = await Promise.all([
          productsRepository.getAll(),
          containerTypesRepository.getAll(),
          clientsRepository.getAll(),
          clientTagsRepository.getData(),
        ])
        const activeProducts = loadedProducts.filter((product) => !product.archived)
        const activeContainerTypes = loadedContainerTypes.filter(
          (containerType) => !containerType.archived,
        )

        if (activeProducts.length === 0 || activeContainerTypes.length === 0) {
          setReferenceError('Справочники товаров или типов тары пусты')
          return
        }

        setProducts(activeProducts)
        setContainerTypes(activeContainerTypes)
        setClients(loadedClients.filter((loadedClient) => !loadedClient.archived))
        setTagsByClientId(mapClientTags(loadedTags))
        if (!editingOperationId) {
          setItems([
            createProductItem(
              1,
              1,
              activeProducts[0]?.id,
              activeContainerTypes[0]?.id,
            ),
          ])
        }
      } catch (error) {
        referenceLoadStarted.current = false
        setReferenceError(getErrorMessage(error, 'Не удалось загрузить справочники'))
      }
    }

    void loadReferences()
  }, [editingOperationId, referenceVersion, screen])

  const invalidateReferences = () => {
    referenceLoadStarted.current = false
    setReferenceVersion((current) => current + 1)
  }

  useEffect(() => {
    if (focusWeighingId === null) {
      return
    }

    const input = weighingInputRefs.current[focusWeighingId]
    input?.focus()
    setFocusWeighingId(null)
  }, [focusWeighingId, items])

  useEffect(() => {
    const pending = pendingRevealRef.current
    if (!pending) return
    const target = pending.type === 'product'
      ? productBlockRefs.current[pending.id]
      : weighingBlockRefs.current[pending.id]
    if (!target) return
    pendingRevealRef.current = null
    positionOperationTarget(target)
  }, [items])

  useEffect(() => {
    if (!saveMessage) {
      return
    }

    const timeoutId = window.setTimeout(() => {
      setSaveMessage(null)
      setSaveSummary(null)
    }, 2800)
    return () => window.clearTimeout(timeoutId)
  }, [saveMessage])

  useEffect(() => {
    if (!futureToast) {
      return
    }

    const timeoutId = window.setTimeout(() => setFutureToast(null), 2000)
    return () => window.clearTimeout(timeoutId)
  }, [futureToast])

  useEffect(() => {
    if (!productToast) return
    const timeoutId = window.setTimeout(() => setProductToast(null), 1800)
    return () => window.clearTimeout(timeoutId)
  }, [productToast])

  useEffect(() => {
    if (newProductForItemId === null) return
    const cancelInlineProduct = (event: PointerEvent) => {
      if (!productCreateRef.current?.contains(event.target as Node)) {
        setNewProductForItemId(null)
        setNewProductName('')
        setProductSelectorError(null)
      }
    }
    document.addEventListener('pointerdown', cancelInlineProduct)
    return () => document.removeEventListener('pointerdown', cancelInlineProduct)
  }, [newProductForItemId])

  useLayoutEffect(() => {
    const pickerOpen = tareSelector !== null || productSelectorItemId !== null
    if (!pickerOpen) return
    const scrollY = pickerScrollYRef.current
    const previousOverflow = document.body.style.overflow
    const previousPosition = document.body.style.position
    const previousTop = document.body.style.top
    const previousWidth = document.body.style.width
    document.body.style.overflow = 'hidden'
    document.body.style.position = 'fixed'
    document.body.style.top = `-${scrollY}px`
    document.body.style.width = '100%'
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setTareSelector(null)
      closeProductSelector()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      window.removeEventListener('keydown', closeOnEscape)
      document.body.style.overflow = previousOverflow
      document.body.style.position = previousPosition
      document.body.style.top = previousTop
      document.body.style.width = previousWidth
      window.scrollTo(0, scrollY)
    }
  }, [productSelectorItemId !== null, tareSelector !== null])

  useEffect(() => {
    const viewport = window.visualViewport
    let sessionAnchor: HTMLElement | null = null
    let blurCheckTimer: number | null = null
    let fallbackTimer: number | null = null
    let viewportSettleTimer: number | null = null
    let firstPositionFrame: number | null = null
    let secondPositionFrame: number | null = null
    let sessionId = 0
    let positionToken = 0
    let sessionActive = false
    let sessionPositioned = false
    let viewportResizeObserved = false
    let sessionViewportHeight = viewport?.height ?? window.innerHeight
    let minimumSessionViewportHeight = sessionViewportHeight
    const isOperationInput = (target: EventTarget | null): target is HTMLInputElement =>
      target instanceof HTMLInputElement && target.dataset.operationInputMode === 'true'
    const getOperationAnchor = (target: HTMLInputElement) => {
      const productBlock = target.closest<HTMLElement>('.product-block')
      const focusedWeighing = target.closest<HTMLElement>('.weighing')
      const firstWeighing = productBlock?.querySelector<HTMLElement>('.weighing')
      return focusedWeighing && focusedWeighing !== firstWeighing
        ? focusedWeighing
        : productBlock
    }
    const updateViewport = () => {
      const keyboardInset = viewport
        ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
        : 0
      document.documentElement.style.setProperty('--keyboard-inset', `${keyboardInset}px`)
      document.documentElement.classList.toggle('operation-keyboard-open', keyboardInset > 48)
      return keyboardInset
    }
    const clearPositionFrames = () => {
      if (firstPositionFrame !== null) window.cancelAnimationFrame(firstPositionFrame)
      if (secondPositionFrame !== null) window.cancelAnimationFrame(secondPositionFrame)
      firstPositionFrame = null
      secondPositionFrame = null
    }
    const clearFallback = () => {
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer)
      fallbackTimer = null
    }
    const clearViewportSettle = () => {
      if (viewportSettleTimer !== null) window.clearTimeout(viewportSettleTimer)
      viewportSettleTimer = null
    }
    const resetPositionSession = () => {
      sessionId += 1
      positionToken += 1
      sessionActive = false
      sessionPositioned = false
      viewportResizeObserved = false
      sessionAnchor = null
      clearFallback()
      clearViewportSettle()
      clearPositionFrames()
    }
    const positionFocusedContext = (expectedSessionId: number, expectedToken: number) => {
      const activeInput = document.activeElement
      if (
        !sessionActive
        || sessionPositioned
        || !operationInputModeCommittedRef.current
        || expectedSessionId !== sessionId
        || expectedToken !== positionToken
        || !isOperationInput(activeInput)
        || !activeInput.dataset.operationFocusContext
        || getOperationAnchor(activeInput) !== sessionAnchor
      ) return
      if (sessionAnchor?.isConnected) {
        const desiredTopOffset = 8
        const absoluteTop = window.scrollY + sessionAnchor.getBoundingClientRect().top
        const targetTop = Math.max(0, absoluteTop - desiredTopOffset)
        sessionPositioned = true
        clearFallback()
        clearViewportSettle()
        clearPositionFrames()
        window.scrollTo({ top: targetTop, behavior: 'auto' })
      }
    }
    const scheduleFocusedContextPosition = (expectedSessionId: number, expectedToken: number) => {
      clearPositionFrames()
      firstPositionFrame = window.requestAnimationFrame(() => {
        firstPositionFrame = null
        secondPositionFrame = window.requestAnimationFrame(() => {
          secondPositionFrame = null
          positionFocusedContext(expectedSessionId, expectedToken)
        })
      })
    }
    const scheduleFallbackPosition = (expectedSessionId: number, expectedToken: number) => {
      clearFallback()
      fallbackTimer = window.setTimeout(() => {
        fallbackTimer = null
        if (!operationInputModeCommittedRef.current) return
        scheduleFocusedContextPosition(expectedSessionId, expectedToken)
      }, 360)
    }
    const scheduleViewportSettledPosition = (expectedSessionId: number, expectedToken: number) => {
      clearViewportSettle()
      viewportSettleTimer = window.setTimeout(() => {
        viewportSettleTimer = null
        scheduleFocusedContextPosition(expectedSessionId, expectedToken)
      }, 180)
    }
    const handleVisualViewportChange = () => {
      updateViewport()
      if (!viewport || !sessionActive) return
      const currentViewportHeight = viewport.height
      minimumSessionViewportHeight = Math.min(minimumSessionViewportHeight, currentViewportHeight)
      const keyboardViewportReduced = minimumSessionViewportHeight < sessionViewportHeight - 40
      if (sessionPositioned) {
        if (keyboardViewportReduced && currentViewportHeight >= sessionViewportHeight - 12) {
          resetPositionSession()
          setIsOperationInputMode(false)
          setIsKeyboardSaveVisible(false)
        }
        return
      }
      if (!sessionAnchor) return
      viewportResizeObserved = true
      clearFallback()
      if (!operationInputModeCommittedRef.current) return
      scheduleViewportSettledPosition(sessionId, positionToken)
    }
    const handleInputModeLayoutCommit = () => {
      if (!sessionActive || sessionPositioned || !viewportResizeObserved) return
      scheduleViewportSettledPosition(sessionId, positionToken)
    }
    operationInputLayoutCommitRef.current = handleInputModeLayoutCommit
    const handleWindowResize = () => {
      updateViewport()
    }
    const handleOperationFocus = (event: FocusEvent) => {
      const target = event.target
      if (!isOperationInput(target)) return
      if (blurCheckTimer !== null) {
        window.clearTimeout(blurCheckTimer)
        blurCheckTimer = null
      }
      setIsOperationInputMode(true)
      setIsKeyboardSaveVisible(Boolean(target.dataset.operationFocusContext))
      if (!target.dataset.operationFocusContext) return
      const nextAnchor = getOperationAnchor(target)
      if (sessionActive && sessionPositioned && nextAnchor === sessionAnchor) return
      if (!sessionActive) {
        sessionId += 1
        sessionActive = true
        viewportResizeObserved = false
        sessionViewportHeight = viewport?.height ?? window.innerHeight
        minimumSessionViewportHeight = sessionViewportHeight
      }
      sessionPositioned = false
      sessionAnchor = nextAnchor
      positionToken += 1
      clearFallback()
      clearPositionFrames()
      clearViewportSettle()
      const expectedSessionId = sessionId
      const expectedToken = positionToken
      if (viewportResizeObserved) {
        scheduleViewportSettledPosition(expectedSessionId, expectedToken)
      } else {
        scheduleFallbackPosition(expectedSessionId, expectedToken)
      }
    }
    const handleOperationBlur = (event: FocusEvent) => {
      if (!isOperationInput(event.target)) return
      if (blurCheckTimer !== null) window.clearTimeout(blurCheckTimer)
      blurCheckTimer = window.setTimeout(() => {
        blurCheckTimer = null
        if (isOperationInput(document.activeElement)) {
          setIsKeyboardSaveVisible(Boolean(document.activeElement.dataset.operationFocusContext))
          return
        }
        setIsOperationInputMode(false)
        setIsKeyboardSaveVisible(false)
        resetPositionSession()
      }, 0)
    }
    viewport?.addEventListener('resize', handleVisualViewportChange)
    viewport?.addEventListener('scroll', handleVisualViewportChange)
    window.addEventListener('resize', handleWindowResize)
    document.addEventListener('focusin', handleOperationFocus)
    document.addEventListener('focusout', handleOperationBlur)
    updateViewport()
    return () => {
      if (blurCheckTimer !== null) window.clearTimeout(blurCheckTimer)
      clearFallback()
      clearViewportSettle()
      clearPositionFrames()
      viewport?.removeEventListener('resize', handleVisualViewportChange)
      viewport?.removeEventListener('scroll', handleVisualViewportChange)
      window.removeEventListener('resize', handleWindowResize)
      document.removeEventListener('focusin', handleOperationFocus)
      document.removeEventListener('focusout', handleOperationBlur)
      if (operationInputLayoutCommitRef.current === handleInputModeLayoutCommit) {
        operationInputLayoutCommitRef.current = null
      }
      document.documentElement.style.removeProperty('--keyboard-inset')
      document.documentElement.classList.remove('operation-keyboard-open')
    }
  }, [])

  const dismissKeyboardAndRun = (action: () => void) => {
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
    action()
  }

  const handleImmediateTouchAction = (
    event: ReactPointerEvent<HTMLElement>,
    action: () => void,
  ) => {
    if (event.pointerType !== 'touch') return
    event.preventDefault()
    lastTouchActionRef.current = { control: event.currentTarget, at: performance.now() }
    dismissKeyboardAndRun(action)
  }

  const handleImmediateClickAction = (
    event: ReactMouseEvent<HTMLElement>,
    action: () => void,
  ) => {
    const lastTouchAction = lastTouchActionRef.current
    if (
      lastTouchAction
      && performance.now() - lastTouchAction.at < 800
    ) {
      event.preventDefault()
      lastTouchActionRef.current = null
      return
    }
    lastTouchActionRef.current = null
    dismissKeyboardAndRun(action)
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
    if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) > 8) {
      gesture.moved = true
    }
  }

  const finishScrollSafeTap = (
    event: ReactPointerEvent<HTMLElement>,
    action?: () => void,
  ) => {
    const gesture = scrollSafeTapRef.current
    if (!gesture || gesture.pointerId !== event.pointerId || gesture.control !== event.currentTarget) return
    scrollSafeTapRef.current = null
    lastTouchActionRef.current = { control: event.currentTarget, at: performance.now() }
    if (!gesture.moved && action) dismissKeyboardAndRun(action)
  }

  const clearSaveMessage = () => {
    setSaveMessage(null)
    setSaveSummary(null)
    setSaveError(null)
    setValidationTarget(null)
  }

  const failValidation = (message: string, target: OperationValidationTarget) => {
    setSaveError(message)
    setValidationTarget(target)
  }

  const openPrimaryScreen = (nextScreen: PrimaryScreen) => {
    setInitialClientId(null)
    setClientSelectionMode(false)
    setClientsTopLevel(true)
    setHistoryTopLevel(true)
    setHistoryClientLink(null)
    setHistoryFocusDay(null)
    if (nextScreen === 'clients') {
      setClientsReturnScreen('home')
    }
    setScreen(nextScreen)
  }

  const closeClients = () => {
    const returnScreen = clientsReturnScreen
    setInitialClientId(null)
    setClientSelectionMode(false)
    setClientsTopLevel(true)
    setHistoryClientLink(null)
    setScreen(returnScreen)
  }

  const openShift = async () => {
    setIsShiftBusy(true)
    setShiftError(null)
    try {
      setActiveShift(await shiftsRepository.openShift())
      void activityRepository.track('shift_open')
    } catch (error) {
      setShiftError(getErrorMessage(error, 'Не удалось открыть смену'))
    } finally {
      setIsShiftBusy(false)
    }
  }

  const closeShift = async (closingNote: string) => {
    setIsShiftBusy(true)
    setShiftError(null)
    try {
      await shiftsRepository.closeShift(closingNote)
      void activityRepository.track('shift_close')
      setActiveShift(null)
      return true
    } catch (error) {
      setShiftError(getErrorMessage(error, 'Не удалось закрыть смену'))
      return false
    } finally {
      setIsShiftBusy(false)
    }
  }

  const openNewOperation = (mode: OperationMode, returnScreen: PrimaryScreen) => {
    nextProductId.current = 2
    nextWeighingId.current = 2
    nextTareId.current = 1
    weighingInputRefs.current = {}
    setOperationMode(mode)
    setOperationReturnScreen(returnScreen)
    setEditingOperationId(null)
    setClient('')
    setSelectedClientId(null)
    setOutsideShift(false)
    setItems([createProductItem(1, 1, products[0]?.id, containerTypes[0]?.id)])
    setFocusWeighingId(null)
    setSaveMessage(null)
    setSaveSummary(null)
    setSaveError(null)
    setValidationTarget(null)
    setProductSelectorItemId(null)
    setNewProductForItemId(null)
    setProductSelectorError(null)
    setProductToast(null)
    initialEditState.current = null
    setScreen('intake')
  }

  const productSummaries = useMemo(
    () => items.map((item) => getProductItemSummary(item, containerTypes)),
    [containerTypes, items],
  )
  const totals = useMemo(
    () => productSummaries.reduce((total, summary) => roundMoney(total + summary.amount), 0),
    [productSummaries],
  )
  const operationTareSummary = useMemo(() => {
    const tareCounts = productSummaries.reduce((allCounts, summary) => {
      summary.tareCounts.forEach(({ label, count }, key) => {
        const current = allCounts.get(key)
        allCounts.set(key, { label, count: (current?.count ?? 0) + count })
      })
      return allCounts
    }, new Map<string, { label: string; count: number }>())
    return formatTareSummary(tareCounts)
  }, [productSummaries])

  const clientSuggestions = useMemo(() => {
    const query = client.trim().toLocaleLowerCase('ru-RU')
    if (!clientSuggestionsOpen || selectedClientId || query.length < 2) return []

    const queryDigits = query.replace(/\D/g, '')
    return clients
      .filter((candidate) => {
        const nameMatches = candidate.name.toLocaleLowerCase('ru-RU').includes(query)
        const phoneMatches =
          queryDigits.length >= 2 &&
          (candidate.phone ?? '').replace(/\D/g, '').includes(queryDigits)
        return nameMatches || phoneMatches
      })
      .sort((left, right) => {
        const leftStarts = left.name.toLocaleLowerCase('ru-RU').startsWith(query)
        const rightStarts = right.name.toLocaleLowerCase('ru-RU').startsWith(query)
        return Number(rightStarts) - Number(leftStarts) || left.name.localeCompare(right.name, 'ru-RU')
      })
      .slice(0, 5)
  }, [client, clients, clientSuggestionsOpen, selectedClientId])

  const visibleProducts = useMemo(() => {
    const query = productSearch.trim().toLocaleLowerCase('ru-RU')
    return query
      ? products.filter((product) => product.name.toLocaleLowerCase('ru-RU').includes(query))
      : products
  }, [productSearch, products])

  const updateProductItem = (
    id: number,
    field: 'productId' | 'price',
    value: string,
  ) => {
    clearSaveMessage()
    setItems((currentItems) =>
      currentItems.map((item) => (item.id === id ? { ...item, [field]: value } : item)),
    )
  }

  const updateWeighing = (
    itemId: number,
    id: number,
    field: 'containerTypeId' | 'containerCount' | 'grossWeight',
    value: string,
  ) => {
    clearSaveMessage()
    setItems((currentItems) =>
      currentItems.map((item) =>
        item.id === itemId
          ? {
              ...item,
              weighings: item.weighings.map((weighing) =>
                weighing.id === id
                  ? field === 'containerTypeId'
                    ? { ...weighing, containerTypeId: value, customContainerName: '', customContainerWeight: '' }
                    : { ...weighing, [field]: value }
                  : weighing,
              ),
            }
          : item,
      ),
    )
  }

  const updateAdditionalTare = (
    itemId: number,
    weighingId: number,
    tareId: number,
    field: 'containerTypeId' | 'containerCount',
    value: string,
  ) => {
    clearSaveMessage()
    setItems((currentItems) => currentItems.map((item) => item.id === itemId
      ? {
          ...item,
          weighings: item.weighings.map((weighing) => weighing.id === weighingId
            ? {
                ...weighing,
                additionalTares: weighing.additionalTares.map((tare) => tare.id === tareId
                  ? field === 'containerTypeId'
                    ? { ...tare, containerTypeId: value, customContainerName: '', customContainerWeight: '' }
                    : { ...tare, [field]: value }
                  : tare),
              }
            : weighing),
        }
      : item))
  }

  const addTare = (itemId: number, weighingId: number) => {
    clearSaveMessage()
    const tareId = nextTareId.current++
    setItems((currentItems) => currentItems.map((item) => item.id === itemId
      ? {
          ...item,
          weighings: item.weighings.map((weighing) => weighing.id === weighingId
            ? {
                ...weighing,
                additionalTares: [...weighing.additionalTares, {
                  id: tareId,
                  containerTypeId: weighing.additionalTares[weighing.additionalTares.length - 1]?.containerTypeId
                    || weighing.containerTypeId
                    || containerTypes[0]?.id
                    || '',
                  customContainerName: '',
                  customContainerWeight: '',
                  containerCount: '',
                }],
              }
            : weighing),
        }
      : item))
  }

  const removeTare = (itemId: number, weighingId: number, tareId: number) => {
    clearSaveMessage()
    setItems((currentItems) => currentItems.map((item) => item.id === itemId
      ? {
          ...item,
          weighings: item.weighings.map((weighing) => weighing.id === weighingId
            ? { ...weighing, additionalTares: weighing.additionalTares.filter((tare) => tare.id !== tareId) }
            : weighing),
        }
      : item))
  }

  const addWeighing = (itemId: number, containerTypeId?: string, focusWeightInput = false) => {
    clearSaveMessage()
    const newWeighingId = nextWeighingId.current
    nextWeighingId.current += 1

    if (!focusWeightInput) pendingRevealRef.current = { type: 'weighing', id: newWeighingId }

    setItems((currentItems) =>
      currentItems.map((item) => {
        if (item.id !== itemId) {
          return item
        }

        const previousWeighing = item.weighings[item.weighings.length - 1]

        return {
          ...item,
          weighings: [
            ...item.weighings,
            {
              id: newWeighingId,
              containerTypeId:
                containerTypeId ?? previousWeighing?.containerTypeId ?? containerTypes[0]?.id ?? '',
              customContainerName: previousWeighing?.customContainerName ?? '',
              customContainerWeight: previousWeighing?.customContainerWeight ?? '',
              containerCount: '',
              grossWeight: '',
              additionalTares: [],
            },
          ],
        }
      }),
    )

    if (focusWeightInput) {
      setFocusWeighingId(newWeighingId)
    }
  }

  const removeWeighing = (itemId: number, weighingId: number) => {
    clearSaveMessage()
    setItems((currentItems) =>
      currentItems.map((item) => {
        if (item.id !== itemId || item.weighings.length <= 1) {
          return item
        }

        return {
          ...item,
          weighings: item.weighings.filter((weighing) => weighing.id !== weighingId),
        }
      }),
    )
  }

  const removeProductItem = (itemId: number) => {
    clearSaveMessage()
    setItems((currentItems) =>
      currentItems.length > 1
        ? currentItems.filter((item) => item.id !== itemId)
        : currentItems,
    )
  }

  const addProductItem = () => {
    clearSaveMessage()
    const productId = nextProductId.current
    const weighingId = nextWeighingId.current
    nextProductId.current += 1
    nextWeighingId.current += 1

    pendingRevealRef.current = { type: 'product', id: productId }
    setItems((currentItems) => [
      ...currentItems,
      createProductItem(productId, weighingId, products[0]?.id, containerTypes[0]?.id),
    ])
  }

  const createQuickProduct = async () => {
    if (!newProductForItemId || !newProductName.trim() || isProductSaving) return
    const name = newProductName.trim()
    if (products.some((product) => normalizeReferenceName(product.name) === normalizeReferenceName(name))) {
      setProductSelectorError('Такой товар уже есть')
      return
    }
    setIsProductSaving(true)
    try {
      const product = await productsRepository.create({ name, archived: false })
      setProducts((current) => [product, ...current])
      updateProductItem(newProductForItemId, 'productId', product.id)
      setNewProductForItemId(null)
      setProductSelectorItemId(null)
      setNewProductName('')
      setProductSelectorError(null)
    } catch (error) {
      setProductSelectorError(getErrorMessage(error, 'Не удалось добавить товар'))
    } finally {
      setIsProductSaving(false)
    }
  }

  const closeProductSelector = () => {
    setProductSelectorItemId(null)
    setProductSearch('')
    setNewProductForItemId(null)
    setNewProductName('')
    setProductSelectorError(null)
  }

  const openProductSelector = (itemId: number, scrollY = window.scrollY) => {
    pickerScrollYRef.current = scrollY
    setProductSelectorItemId(itemId)
    setProductSearch('')
    setNewProductForItemId(null)
    setProductSelectorError(null)
  }

  const deleteProductFromSelector = async (product: Product) => {
    if (isProductSaving) return
    setIsProductSaving(true)
    setProductSelectorError(null)
    try {
      await productsRepository.delete(product.id)
      const remainingProducts = products.filter((item) => item.id !== product.id)
      setProducts(remainingProducts)
      setItems((current) => current.map((item) => item.productId === product.id
        ? { ...item, productId: remainingProducts[0]?.id ?? '' }
        : item))
    } catch (error) {
      if (error instanceof ProductInUseError) setProductToast('Товар используется в истории')
      else setProductSelectorError(getErrorMessage(error, 'Не удалось удалить товар'))
    } finally {
      setIsProductSaving(false)
    }
  }

  const openTareSelector = (itemId: number, weighingId: number, tareId: number | null, scrollY = window.scrollY) => {
    pickerScrollYRef.current = scrollY
    setTareSelector({ itemId, weighingId, tareId })
    setTareSearch('')
    setCustomTareFormOpen(false)
    setNewTareName('')
    setNewTareWeight('')
    setTareFormError(null)
  }

  const applyCustomTare = () => {
    if (!tareSelector) return
    const name = newTareName.trim()
    const weight = parseDecimalInput(newTareWeight)
    if (!Number.isFinite(weight) || weight <= 0 || weight > 1000) {
      setTareFormError('Введите вес больше 0 и не больше 1000 кг')
      return
    }
    setItems((currentItems) => currentItems.map((item) => item.id === tareSelector.itemId
      ? { ...item, weighings: item.weighings.map((weighing) => weighing.id === tareSelector.weighingId
        ? tareSelector.tareId === null
          ? { ...weighing, containerTypeId: '', customContainerName: name, customContainerWeight: formatDecimalInput(roundWeight(weight), 3) }
          : {
              ...weighing,
              additionalTares: weighing.additionalTares.map((tare) => tare.id === tareSelector.tareId
                ? { ...tare, containerTypeId: '', customContainerName: name, customContainerWeight: formatDecimalInput(roundWeight(weight), 3) }
                : tare),
            }
        : weighing) }
      : item))
    setTareSelector(null)
  }

  const finishOperationEdit = () => {
    setEditingOperationId(null)
    setSelectedClientId(null)
    initialEditState.current = null
    if (operationReturnClientId) {
      setInitialClientId(operationReturnClientId)
      setClientSelectionMode(false)
      setClientsTopLevel(false)
      setScreen('clients')
      setOperationReturnClientId(null)
      return
    }
    setScreen(operationReturnScreen)
  }

  const savePurchase = async () => {
    if (saveInFlightRef.current) return
    setSaveMessage(null)
    setSaveError(null)
    setValidationTarget(null)

    if (items.length === 0) {
      setSaveError('Добавьте хотя бы один товар')
      return
    }

    const purchaseItems: PurchaseItemInput[] = []

    for (const item of items) {
      const price = parseDecimalInput(item.price)
      if (!item.productId) {
        failValidation('Выберите товар', { itemId: item.id, field: 'product' })
        return
      }
      if (item.price.trim() === '' || !Number.isFinite(price) || price <= 0) {
        failValidation('Укажите цену за кг', { itemId: item.id, field: 'price' })
        return
      }

      if (item.weighings.length === 0) {
        setSaveError('Добавьте хотя бы одно взвешивание')
        return
      }

      const measurements = [] as PurchaseItemInput['measurements']

      for (const weighing of item.weighings) {
        const grossWeight = parseDecimalInput(weighing.grossWeight)
        const containerCount = Number(weighing.containerCount)
        const customContainerWeight = parseDecimalInput(weighing.customContainerWeight)
        const container = containerTypes.find(
          (containerType) => containerType.id === weighing.containerTypeId,
        )

        if (weighing.grossWeight.trim() === '' || !Number.isFinite(grossWeight) || grossWeight <= 0) {
          failValidation('Укажите вес на весах', {
            itemId: item.id,
            weighingId: weighing.id,
            field: 'gross-weight',
          })
          return
        }
        if (weighing.containerCount.trim() === '' || containerCount <= 0 || !Number.isInteger(containerCount)) {
          failValidation('Укажите количество', {
            itemId: item.id,
            weighingId: weighing.id,
            field: 'container-count',
          })
          return
        }
        if (!container && (!Number.isFinite(customContainerWeight) || customContainerWeight <= 0)) {
          failValidation('Выберите тип тары', {
            itemId: item.id,
            weighingId: weighing.id,
            field: 'container',
          })
          return
        }

        let tareWeight = roundWeight((container?.weight ?? customContainerWeight) * containerCount)
        const additionalTares = [] as PurchaseItemInput['measurements'][number]['additional_tares']
        for (const tare of weighing.additionalTares) {
          const tareContainer = containerTypes.find((containerType) => containerType.id === tare.containerTypeId)
          const tareCount = Number(tare.containerCount)
          const tareCustomWeight = parseDecimalInput(tare.customContainerWeight)
          if (tare.containerCount.trim() === '' || tareCount <= 0 || !Number.isInteger(tareCount)) {
            failValidation('Укажите количество дополнительной тары', {
              itemId: item.id,
              weighingId: weighing.id,
              tareId: tare.id,
              field: 'container-count',
            })
            return
          }
          if (!tareContainer && (!Number.isFinite(tareCustomWeight) || tareCustomWeight <= 0)) {
            failValidation('Выберите тип дополнительной тары', {
              itemId: item.id,
              weighingId: weighing.id,
              tareId: tare.id,
              field: 'container',
            })
            return
          }
          tareWeight = roundWeight(tareWeight + (tareContainer?.weight ?? tareCustomWeight) * tareCount)
          additionalTares.push({
            container_type_id: tareContainer?.id ?? '',
            custom_container_weight: tareContainer ? null : roundWeight(tareCustomWeight),
            custom_container_name: tareContainer ? null : tare.customContainerName.trim() || null,
            container_count: tareCount,
          })
        }
        if (tareWeight > grossWeight) {
          failValidation('Вес тары больше веса на весах', {
            itemId: item.id,
            weighingId: weighing.id,
            field: 'net-weight',
          })
          return
        }
        if (roundWeight(grossWeight - tareWeight) <= 0) {
          failValidation('Чистый вес должен быть больше 0', {
            itemId: item.id,
            weighingId: weighing.id,
            field: 'net-weight',
          })
          return
        }

        measurements.push({
          container_type_id: container?.id ?? '',
          custom_container_weight: container ? null : roundWeight(customContainerWeight),
          custom_container_name: container ? null : weighing.customContainerName.trim() || null,
          container_count: containerCount,
          gross_weight: grossWeight,
          additional_tares: additionalTares,
        })
      }

      purchaseItems.push({
        product_id: item.productId,
        price,
        measurements,
      })
    }

    saveInFlightRef.current = true
    setIsSaving(true)
    try {
      const input: CreatePurchaseInput = {
        type: operationMode === 'purchase' ? 'Purchase' : 'Sale',
        client_id: selectedClientId,
        client_name: client.trim() || null,
        comment: null,
        items: purchaseItems,
      }

      if (editingOperationId) {
        if (initialEditState.current === normalizePurchase(input)) {
          finishOperationEdit()
          return
        }

        const updatedOperation = await operationsRepository.updatePurchase(editingOperationId, input)
        if (updatedOperation.shift_id === activeShift?.id) {
          setShiftRefreshVersion((current) => {
            const next = current + 1
            void shiftsRepository.getDashboard(activeShift.id, next)
            return next
          })
        }
        finishOperationEdit()
        return
      }

      const savedOperation = await operationsRepository.createPurchase(input, outsideShift)
      if (savedOperation.shift_id === activeShift?.id) {
        setShiftRefreshVersion((current) => {
          const next = current + 1
          void shiftsRepository.getDashboard(activeShift.id, next)
          return next
        })
      }

      const completedSummary = items.length === 1
        ? `${products.find((product) => product.id === items[0].productId)?.name ?? 'Товар'} · ${formatWeight(productSummaries[0]?.netWeight ?? 0)} · ${formatMoney(productSummaries[0]?.amount ?? 0, identity.currency)}`
        : `${items.length} товара · ${formatMoney(totals, identity.currency)}`
      const lastItem = items[items.length - 1]
      const lastFilledWeighing = [...items]
        .reverse()
        .flatMap((item) => [...item.weighings].reverse())
        .find((weighing) => weighing.grossWeight.trim() !== '')
      const nextProductIdValue = lastItem?.productId || products[0]?.id
      const nextContainerTypeIdValue =
        lastFilledWeighing?.containerTypeId || containerTypes[0]?.id

      nextProductId.current = 2
      nextWeighingId.current = 2
      nextTareId.current = 1
      weighingInputRefs.current = {}
      setFocusWeighingId(null)
      setClient('')
      setSelectedClientId(null)
      setOutsideShift(false)
      setItems([
        createProductItem(1, 1, nextProductIdValue, nextContainerTypeIdValue),
      ])
      setSaveMessage(operationMode === 'purchase' ? '✓ Приемка сохранена' : '✓ Продажа сохранена')
      setSaveSummary(completedSummary)
    } catch (error) {
      setSaveError(getErrorMessage(error, operationMode === 'purchase' ? 'Не удалось сохранить приемку' : 'Не удалось сохранить продажу'))
    } finally {
      saveInFlightRef.current = false
      setIsSaving(false)
    }
  }

  const editPurchase = async (operationId: string, returnClientId: string | null = null, returnToClientList = false, returnScreen?: PrimaryScreen) => {
    setSaveMessage(null)
    setSaveSummary(null)
    setSaveError(null)
    setEditingOperationId(operationId)
    setOperationReturnClientId(returnClientId)
    setOperationReturnClientToList(returnToClientList)
    setOperationReturnScreen(returnScreen ?? (returnClientId ? 'clients' : 'history'))
    setOutsideShift(false)
    setScreen('intake')

    try {
      const operation = await operationsRepository.getPurchaseDetails(operationId)
      let productItemId = 1
      let weighingId = 1
      let tareId = 1
      const orderedOperationItems = [...operation.operation_items].sort((left, right) => left.position - right.position)
      const loadedItems = orderedOperationItems.map((item) => ({
        id: productItemId++,
        productId: item.product_id,
        price: formatDecimalInput(item.price, 2),
        weighings: [...item.measurements].sort((left, right) => left.position - right.position).map((measurement) => ({
          id: weighingId++,
          containerTypeId: measurement.container_type_id ?? '',
          customContainerName: measurement.custom_container_name ?? '',
          customContainerWeight: measurement.custom_container_weight === null ? '' : formatDecimalInput(measurement.custom_container_weight, 3),
          containerCount: formatDecimalInput(measurement.container_count, 0),
          grossWeight: formatDecimalInput(measurement.gross_weight, 3),
          additionalTares: [...(measurement.additional_tares ?? [])].sort((left, right) => left.position - right.position).map((tare) => ({
            id: tareId++,
            containerTypeId: tare.container_type_id ?? '',
            customContainerName: tare.custom_container_name ?? '',
            customContainerWeight: tare.custom_container_weight === null ? '' : formatDecimalInput(tare.custom_container_weight, 3),
            containerCount: formatDecimalInput(tare.container_count, 0),
          })),
        })),
      }))

      setClient(operation.client_name ?? '')
      setOperationMode(operation.type === 'Sale' ? 'sale' : 'purchase')
      setItems(loadedItems)
      setSelectedClientId(operation.client_id)
      initialEditState.current = normalizePurchase({
        type: operation.type,
        client_id: operation.client_id,
        client_name: operation.client_name?.trim() || null,
        items: orderedOperationItems.map((item) => ({
          product_id: item.product_id,
          price: item.price,
          measurements: [...item.measurements].sort((left, right) => left.position - right.position).map((measurement) => ({
            container_type_id: measurement.container_type_id ?? '',
            custom_container_weight: measurement.custom_container_weight,
            custom_container_name: measurement.custom_container_name,
            container_count: measurement.container_count,
            gross_weight: measurement.gross_weight,
            additional_tares: [...(measurement.additional_tares ?? [])].sort((left, right) => left.position - right.position).map((tare) => ({
              container_type_id: tare.container_type_id ?? '',
              custom_container_weight: tare.custom_container_weight,
              custom_container_name: tare.custom_container_name,
              container_count: tare.container_count,
            })),
          })),
        })),
      })
      nextProductId.current = productItemId
      nextWeighingId.current = weighingId
      nextTareId.current = tareId
      weighingInputRefs.current = {}
    } catch (error) {
      setSaveError(getErrorMessage(error, 'Не удалось загрузить операцию'))
      setEditingOperationId(null)
      setSelectedClientId(null)
      initialEditState.current = null
    }
  }

  if (screen === 'home') {
    return <div className="app-shell"><HomeScreen activeShift={activeShift} shiftRefreshVersion={shiftRefreshVersion} isShiftBusy={isShiftBusy} shiftError={shiftError} onOpenOperation={(mode) => openNewOperation(mode, 'home')} onOpenShift={() => void openShift()} onCloseShift={closeShift} onOpenShiftOperation={(operationId) => void editPurchase(operationId, null, false, 'home')} onOpenClient={(clientId) => { setInitialClientId(clientId); setClientSelectionMode(false); setClientsReturnScreen('home'); setClientsTopLevel(false); setScreen('clients') }} /><BottomNav active="home" onNavigate={openPrimaryScreen} onPurchase={() => openNewOperation('purchase', 'home')} /></div>
  }

  if (screen === 'history') {
    return (
      <div className="app-shell">
        <History
          onEdit={(id, dayKey) => {
            setHistoryFocusDay(dayKey)
            void editPurchase(id, null, false, 'history')
          }}
          initialDayKey={historyFocusDay}
          onTopLevelChange={(isTopLevel) => {
            setHistoryTopLevel(isTopLevel)
            if (isTopLevel) setHistoryFocusDay(null)
          }}
          onAddClient={(operationId, clientName, dayKey) => {
            setHistoryClientLink({ operationId, clientName, dayKey })
            setInitialClientId(null)
            setClientSelectionMode(false)
            setClientsReturnScreen('history')
            setClientsTopLevel(false)
            setScreen('clients')
          }}
          onOpenClient={(id, dayKey) => {
            setHistoryClientLink(null)
            setHistoryFocusDay(dayKey)
            setInitialClientId(id)
            setOperationReturnClientToList(false)
            setClientSelectionMode(false)
            setClientsReturnScreen('history')
            setClientsTopLevel(false)
            setScreen('clients')
          }}
        />
        {historyTopLevel && <BottomNav active="history" onNavigate={openPrimaryScreen} onPurchase={() => openNewOperation('purchase', 'history')} />}
      </div>
    )
  }

  if (screen === 'clients') {
    return (
      <div className={clientsTopLevel ? 'app-shell' : undefined}>
        <Clients
          key={`${clientSelectionMode}-${initialClientId ?? 'list'}-${historyClientLink?.operationId ?? 'none'}`}
          selectionMode={clientSelectionMode}
          initialClientId={initialClientId}
          initialCreateName={historyClientLink?.clientName}
          initialClientBackToList={operationReturnClientToList}
          onTopLevelChange={(isTopLevel) => setClientsTopLevel(isTopLevel && clientsReturnScreen === 'home')}
          onBack={closeClients}
          onSelect={(selectedClient) => {
            setSelectedClientId(selectedClient.id)
            setClient(selectedClient.name)
            setClientSuggestionsOpen(false)
            setClientSelectionMode(false)
            setInitialClientId(null)
            setScreen('intake')
          }}
          onClientCreated={historyClientLink ? async (createdClient) => {
            try {
              await operationsRepository.linkClient(historyClientLink.operationId, createdClient.id)
              setHistoryFocusDay(historyClientLink.dayKey)
              setHistoryClientLink(null)
              setHistoryTopLevel(true)
              setScreen('history')
            } catch (error) {
              console.error(error)
              throw new Error('OPERATION_LINK_FAILED')
            }
          } : undefined}
          onClientUpdated={(updatedClient) => {
            setClients((current) => {
              const withoutClient = current.filter((item) => item.id !== updatedClient.id)
              return updatedClient.archived ? withoutClient : [updatedClient, ...withoutClient]
            })
          }}
          onClientDeleted={(id) => setClients((current) => current.filter((item) => item.id !== id))}
          onOpenOperation={(operationId, clientId, returnToClientList) => void editPurchase(operationId, clientId, returnToClientList)}
          onTagsChanged={() => void clientTagsRepository.getData().then((data) => setTagsByClientId(mapClientTags(data)))}
        />
        {clientsTopLevel && <BottomNav active="clients" onNavigate={openPrimaryScreen} onPurchase={() => openNewOperation('purchase', 'clients')} />}
      </div>
    )
  }

  if (screen === 'more') {
    return <div className="app-shell"><MoreScreen onOpen={setScreen} onComingSoon={(feature) => setFutureToast(`${feature.title} — скоро`)} />{futureToast && <div className="app-toast" role="status">{futureToast}</div>}<BottomNav active="more" onNavigate={openPrimaryScreen} onPurchase={() => openNewOperation('purchase', 'more')} /></div>
  }

  if (screen === 'statistics') {
    return <Statistics onBack={() => openPrimaryScreen('more')} />
  }

  if (screen === 'references') {
    return <ReferenceData onBack={() => openPrimaryScreen('more')} onReferencesChanged={invalidateReferences} />
  }

  if (screen === 'settings') {
    return <SettingsScreen onBack={() => openPrimaryScreen('more')} />
  }

  if (screen === 'coming-soon' && comingSoonFeature) {
    return <PlaceholderScreen title={comingSoonFeature.title} description={comingSoonFeature.description} bullets={comingSoonFeature.bullets} onBack={() => openPrimaryScreen('more')} />
  }

  const intakePage = (
    <main className={`intake-page operation-mode-${operationMode}${isOperationInputMode ? ' operation-input-mode' : ''}`}>
      <PageHeader
        className="intake-header"
        title={editingOperationId ? `Редактирование ${operationMode === 'purchase' ? 'приемки' : 'продажи'}` : `Новая ${operationMode === 'purchase' ? 'приемка' : 'продажа'}`}
        onBack={editingOperationId ? finishOperationEdit : undefined}
      />

      <div className="operation-top-controls">
        <div className="operation-mode-switch" aria-label="Тип операции">
          <button type="button" className={operationMode === 'purchase' ? 'active' : ''} aria-pressed={operationMode === 'purchase'} onPointerDown={(event) => handleImmediateTouchAction(event, () => setOperationMode('purchase'))} onClick={(event) => handleImmediateClickAction(event, () => setOperationMode('purchase'))}><span aria-hidden="true">↓</span> Приемка</button>
          <button type="button" className={operationMode === 'sale' ? 'active' : ''} aria-pressed={operationMode === 'sale'} onPointerDown={(event) => handleImmediateTouchAction(event, () => setOperationMode('sale'))} onClick={(event) => handleImmediateClickAction(event, () => setOperationMode('sale'))}><span aria-hidden="true">↑</span> Продажа</button>
        </div>

        {!editingOperationId && (
          <div className="operation-shift-context">
            <button
              type="button"
              className="operation-shift-toggle"
              role="checkbox"
              aria-checked={outsideShift}
              onPointerDown={(event) => handleImmediateTouchAction(event, () => setOutsideShift((current) => !current))}
              onClick={(event) => handleImmediateClickAction(event, () => setOutsideShift((current) => !current))}
            >
              <span className="operation-shift-checkbox" aria-hidden="true">{outsideShift ? '✓' : ''}</span>
              <span>Вне смены</span>
            </button>
          </div>
        )}
      </div>

      <form className="intake-form">
        <div className="client-field">
          <label htmlFor="client">Клиент</label>
          <div className="client-input-row">
            <input
              id="client"
              data-operation-input-mode="true"
              type="text"
              value={client}
              onChange={(event) => {
                clearSaveMessage()
                setSelectedClientId(null)
                setClientSuggestionsOpen(true)
                setClient(event.target.value)
              }}
              onFocus={() => setClientSuggestionsOpen(true)}
              onBlur={() => window.setTimeout(() => setClientSuggestionsOpen(false), 150)}
              placeholder="Введите имя или название"
            />
            <button
              type="button"
              className="client-cards-button"
              aria-label="Из списка"
              onPointerDown={(event) => handleImmediateTouchAction(event, () => { setInitialClientId(null); setClientSelectionMode(true); setClientsReturnScreen('intake'); setClientsTopLevel(true); setScreen('clients') })}
              onClick={(event) => handleImmediateClickAction(event, () => { setInitialClientId(null); setClientSelectionMode(true); setClientsReturnScreen('intake'); setClientsTopLevel(true); setScreen('clients') })}
            >
              📇 Из списка
            </button>
          </div>
          {selectedClientId && <span className="selected-client-indicator">Клиент из базы</span>}
          {clientSuggestions.length > 0 && (
            <div className="client-suggestions">
              <span className="client-suggestions-label">Найдено в клиентах</span>
              {clientSuggestions.map((suggestedClient) => (
                <button
                  type="button"
                  className="client-suggestion"
                  key={suggestedClient.id}
                  aria-label={`Выбрать клиента ${suggestedClient.name}${
                    suggestedClient.phone ? ` ${formatPhoneDisplay(suggestedClient.phone)}` : ''
                  }`}
                  onClick={() => {
                    clearSaveMessage()
                    setSelectedClientId(suggestedClient.id)
                    setClient(suggestedClient.name)
                    setClientSuggestionsOpen(false)
                  }}
                >
                  <span>
                    <strong>{suggestedClient.name}</strong>
                    {(suggestedClient.phone || suggestedClient.location) && (
                      <small>
                        {[suggestedClient.phone ? formatPhoneDisplay(suggestedClient.phone) : null, suggestedClient.location]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    )}
                    {suggestedClient.notes?.trim() && (
                      <small className="client-note-preview">{suggestedClient.notes.trim()}</small>
                    )}
                    <ClientTagChips tags={tagsByClientId[suggestedClient.id] ?? []} limit={2} />
                  </span>
                  <span aria-hidden="true">›</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="product-items">
          {referenceError && <p role="alert">Не удалось загрузить справочники: {referenceError}</p>}
          {items.map((item) => {
            const summary = productSummaries.find((candidate) => candidate.id === item.id)
            const tareSummary = summary ? formatTareSummary(summary.tareCounts, false) : ''
            return <section
              className={`product-block${items.length > 1 ? ' removable' : ''}`}
              key={item.id}
              ref={(element) => {
                productBlockRefs.current[item.id] = element
              }}
            >
              <button
                type="button"
                className="remove-product-button"
                aria-label={`Удалить товар ${
                  products.find((product) => product.id === item.productId)?.name ?? ''
                }`}
                title="Удалить весь товар"
                onPointerDown={(event) => handleImmediateTouchAction(event, () => removeProductItem(item.id))}
                onClick={(event) => handleImmediateClickAction(event, () => removeProductItem(item.id))}
                disabled={items.length === 1}
              >
                ×
              </button>
              <div className="product-fields">
                <div className="operation-field">
                  <span>Товар</span>
                  <button type="button" className="product-selector-trigger" aria-invalid={validationTarget?.itemId === item.id && validationTarget.field === 'product'} onPointerDown={(event) => { const scrollY = window.scrollY; handleImmediateTouchAction(event, () => openProductSelector(item.id, scrollY)) }} onClick={(event) => handleImmediateClickAction(event, () => openProductSelector(item.id))}>
                    <span className="product-selector-value">{products.find((product) => product.id === item.productId)?.name ?? 'Выбрать товар'}</span>
                    <span aria-hidden="true">⌄</span>
                  </button>
                </div>

                <div className="operation-field">
                  <span>Цена за кг</span>
                  <input
                    aria-label="Цена за кг"
                    data-operation-input-mode="true"
                    data-operation-focus-context="price"
                    data-operation-product-id={item.id}
                    aria-invalid={validationTarget?.itemId === item.id && validationTarget.field === 'price'}
                    type="text"
                    inputMode="decimal"
                    value={item.price}
                    onChange={(event) => updateProductItem(item.id, 'price', event.target.value)}
                    placeholder="0"
                  />
                </div>
              </div>

              <section
                className="weighings"
                aria-label={`Взвешивания товара ${
                  products.find((product) => product.id === item.productId)?.name ?? ''
                }`}
              >
                <h2>Взвешивания</h2>

                {item.weighings.map((weighing, index) => {
                  const grossWeight = parseDecimalInput(weighing.grossWeight) || 0
                  const tareWeight = getTareRows(weighing).reduce(
                    (total, tare) => total + getTareRowWeight(tare, containerTypes),
                    0,
                  )
                  const netWeight = weighing.grossWeight === '' ? 0 : roundWeight(grossWeight - tareWeight)

                  return (
                    <div
                      className={`weighing${index === item.weighings.length - 1 ? ' weighing-active' : ''}${item.weighings.length === 1 ? ' weighing-single' : ''}`}
                      key={weighing.id}
                      ref={(element) => {
                        weighingBlockRefs.current[weighing.id] = element
                      }}
                    >
                      <button
                        type="button"
                        className="remove-weighing-button"
                        aria-label="Удалить взвешивание"
                        title="Удалить всё взвешивание"
                        onPointerDown={(event) => handleImmediateTouchAction(event, () => removeWeighing(item.id, weighing.id))}
                        onClick={(event) => handleImmediateClickAction(event, () => removeWeighing(item.id, weighing.id))}
                        disabled={item.weighings.length === 1}
                      >
                        🗑️
                      </button>

                      <div className="tare-rows">
                        {getTareRows(weighing).map((tare, tareIndex) => {
                          const isPrimaryTare = tareIndex === 0
                          const tareId = isPrimaryTare ? null : tare.id
                          const tareContainer = containerTypes.find((containerType) => containerType.id === tare.containerTypeId)
                          const tareCustomWeight = parseDecimalInput(tare.customContainerWeight) || 0
                          const hasValidationError = validationTarget?.itemId === item.id
                            && validationTarget.weighingId === weighing.id
                            && (isPrimaryTare ? validationTarget.tareId === undefined : validationTarget.tareId === tare.id)

                          return <div className="tare-row" key={isPrimaryTare ? 'primary' : tare.id}>
                            <span className="tare-row-index">Тара {tareIndex + 1}</span>
                            <button
                              type="button"
                              className="tare-selector-trigger"
                              aria-invalid={hasValidationError && validationTarget.field === 'container'}
                              onPointerDown={(event) => { const scrollY = window.scrollY; handleImmediateTouchAction(event, () => openTareSelector(item.id, weighing.id, tareId, scrollY)) }}
                              onClick={(event) => handleImmediateClickAction(event, () => openTareSelector(item.id, weighing.id, tareId))}
                            >
                              <span className="tare-selector-value">
                                <strong>{tareContainer?.name ?? (tareCustomWeight > 0 ? tare.customContainerName.trim() || 'Своя тара' : 'Выбрать тару')}</strong>
                                {(tareContainer || tareCustomWeight > 0) && <small>· {formatWeight(tareContainer?.weight ?? tareCustomWeight)}</small>}
                              </span>
                              <span aria-hidden="true">⌄</span>
                            </button>
                            <span className="tare-row-count weighing-value-with-unit">
                              <input
                                aria-label={`Количество тары ${tareIndex + 1}`}
                                data-operation-input-mode="true"
                                data-operation-focus-context="container-count"
                                data-operation-product-id={item.id}
                                aria-invalid={hasValidationError && (validationTarget.field === 'container-count' || validationTarget.field === 'net-weight')}
                                type="text"
                                inputMode="numeric"
                                value={tare.containerCount}
                                onChange={(event) => {
                                  if (isPrimaryTare) updateWeighing(item.id, weighing.id, 'containerCount', event.target.value)
                                  else updateAdditionalTare(item.id, weighing.id, tare.id, 'containerCount', event.target.value)
                                }}
                                placeholder="0"
                              />
                              <small>шт</small>
                            </span>
                            {isPrimaryTare
                              ? <span className="tare-row-delete-slot" aria-hidden="true" />
                              : <button
                                  type="button"
                                  className="remove-additional-tare"
                                  aria-label={`Удалить тару ${tareIndex + 1}`}
                                  onPointerDown={handleScrollSafeTapStart}
                                  onPointerMove={handleScrollSafeTapMove}
                                  onPointerUp={(event) => finishScrollSafeTap(event, () => removeTare(item.id, weighing.id, tare.id))}
                                  onPointerCancel={(event) => finishScrollSafeTap(event)}
                                  onClick={(event) => handleImmediateClickAction(event, () => removeTare(item.id, weighing.id, tare.id))}
                                >×</button>}
                          </div>
                        })}

                        <button
                          type="button"
                          className="add-tare-button"
                          onPointerDown={handleScrollSafeTapStart}
                          onPointerMove={handleScrollSafeTapMove}
                          onPointerUp={(event) => finishScrollSafeTap(event, () => addTare(item.id, weighing.id))}
                          onPointerCancel={(event) => finishScrollSafeTap(event)}
                          onClick={(event) => handleImmediateClickAction(event, () => addTare(item.id, weighing.id))}
                        >+ Добавить тару</button>
                      </div>

                      <div className="weighing-field weighing-field-gross">
                        <span className="weighing-field-label">Вес на весах</span>
                        <span className="weighing-value-with-unit">
                          <input
                            aria-label="Вес на весах кг"
                            data-operation-input-mode="true"
                            data-operation-focus-context="gross-weight"
                            data-operation-product-id={item.id}
                            aria-invalid={validationTarget?.itemId === item.id && validationTarget.weighingId === weighing.id && (validationTarget.field === 'gross-weight' || validationTarget.field === 'net-weight')}
                            ref={(element) => {
                              weighingInputRefs.current[weighing.id] = element
                            }}
                            type="text"
                            inputMode="decimal"
                            value={weighing.grossWeight}
                            onChange={(event) =>
                              updateWeighing(item.id, weighing.id, 'grossWeight', event.target.value)
                            }
                            placeholder="0"
                          />
                          <small>кг</small>
                        </span>
                      </div>

                      <dl className="weighing-result">
                        <div>
                          <dt>Вес тары:</dt>
                          <dd>{formatWeight(tareWeight)}</dd>
                        </div>
                        <div>
                          <dt>Чистый вес:</dt>
                          <dd>{formatWeight(netWeight)}</dd>
                        </div>
                      </dl>
                    </div>
                  )
                })}

              </section>

              <div className="product-footer">
                <div className="product-total">
                  <span>Итого</span>
                  <div className="product-total-values">
                    <strong>{formatWeight(summary?.netWeight ?? 0)}</strong>
                    <span className="product-total-separator">/</span>
                    <strong>{formatMoney(summary?.amount ?? 0, identity.currency)}</strong>
                  </div>
                  {tareSummary && <small className="product-tare-summary">{tareSummary}</small>}
                </div>
                <button
                  type="button"
                  className="add-weighing-button"
                  onPointerDown={handleScrollSafeTapStart}
                  onPointerMove={handleScrollSafeTapMove}
                  onPointerUp={(event) => finishScrollSafeTap(event, () => addWeighing(item.id))}
                  onPointerCancel={(event) => finishScrollSafeTap(event)}
                  onClick={(event) => handleImmediateClickAction(event, () => addWeighing(item.id))}
                >
                  + Добавить взвешивание
                </button>
              </div>
            </section>
          })}

          <button
            type="button"
            className="add-product-button"
            onPointerDown={handleScrollSafeTapStart}
            onPointerMove={handleScrollSafeTapMove}
            onPointerUp={(event) => finishScrollSafeTap(event, addProductItem)}
            onPointerCancel={(event) => finishScrollSafeTap(event)}
            onClick={(event) => handleImmediateClickAction(event, addProductItem)}
          >
            + Добавить товар
          </button>
          {isKeyboardSaveVisible && <div className="operation-keyboard-save">
            <button
              type="button"
              disabled={isSaving || Boolean(referenceError) || items.length === 0}
              onPointerDown={(event) => {
                if (event.pointerType !== 'touch') return
                event.preventDefault()
                lastTouchActionRef.current = { control: event.currentTarget, at: performance.now() }
                void savePurchase()
              }}
              onClick={(event) => {
                const lastTouchAction = lastTouchActionRef.current
                if (lastTouchAction?.control === event.currentTarget && performance.now() - lastTouchAction.at < 800) {
                  event.preventDefault()
                  lastTouchActionRef.current = null
                  return
                }
                lastTouchActionRef.current = null
                void savePurchase()
              }}
            >
              {isSaving ? 'Сохранение...' : operationMode === 'purchase' ? 'Сохранить приемку' : 'Сохранить продажу'}
            </button>
          </div>}
        </div>
      </form>

      <section className="totals" aria-label="Итоги операции">
        <div className="operation-total-summary">
          <p><span>Общий итог:</span><strong>{formatMoney(totals, identity.currency)}</strong></p>
          <div className="operation-product-weights">
            {items.map((item) => <p key={item.id}><span>{products.find((product) => product.id === item.productId)?.name ?? 'Товар'}:</span><strong>{formatWeight(productSummaries.find((summary) => summary.id === item.id)?.netWeight ?? 0)}</strong></p>)}
          </div>
          {operationTareSummary && <div className="operation-tare-summary"><span>Тара</span>{operationTareSummary.split('\n').map((line, index) => <strong key={`${line}-${index}`}>{line}</strong>)}</div>}
        </div>
        {saveMessage && <div className="operation-save-success" role="status"><strong>{saveMessage}</strong>{saveSummary && <span>{saveSummary}</span>}</div>}
        {saveError && <p role="alert">{saveError}</p>}
        <button
          type="button"
          disabled={isSaving || Boolean(referenceError) || items.length === 0}
          onPointerDown={(event) => handleImmediateTouchAction(event, () => void savePurchase())}
          onClick={(event) => handleImmediateClickAction(event, () => void savePurchase())}
        >
          {isSaving ? 'Сохранение...' : operationMode === 'purchase' ? 'Сохранить приемку' : 'Сохранить продажу'}
        </button>
      </section>
      {productSelectorItemId !== null && <div className="history-sheet-backdrop picker-backdrop" onClick={closeProductSelector}><section className="history-sheet picker-sheet product-selector-sheet" role="dialog" aria-modal="true" aria-labelledby="product-selector-title" onClick={(event) => event.stopPropagation()}>
        <header className="picker-sheet-header"><h2 id="product-selector-title">Товар</h2><button type="button" aria-label="Закрыть выбор товара" title="Закрыть" onClick={closeProductSelector}>×</button></header>
        <label className="picker-search"><span>Поиск</span><input type="search" value={productSearch} onChange={(event) => setProductSearch(event.target.value)} placeholder="Название товара" /></label>
        <div className="product-selector-options">{visibleProducts.map((product) => { const selected = items.find((item) => item.id === productSelectorItemId)?.productId === product.id; return <div className={`product-selector-row${selected ? ' selected' : ''}`} key={product.id}><button type="button" className="product-selector-choice" onClick={() => { updateProductItem(productSelectorItemId, 'productId', product.id); closeProductSelector() }}><span>{product.name}</span><span className="product-selector-check" aria-hidden="true">{selected ? '✓' : ''}</span></button><button type="button" className="product-selector-delete" aria-label={`Удалить товар ${product.name}`} disabled={isProductSaving} onClick={() => void deleteProductFromSelector(product)}>🗑</button></div> })}{visibleProducts.length === 0 && <p className="placeholder-note">Ничего не найдено</p>}</div>
        <div className="product-selector-actions">{newProductForItemId === productSelectorItemId ? <div className="inline-product-create" ref={productCreateRef}><input autoFocus aria-label="Название нового товара" value={newProductName} onChange={(event) => { setNewProductName(event.target.value); setProductSelectorError(null) }} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void createQuickProduct() } if (event.key === 'Escape') { setNewProductForItemId(null); setNewProductName(''); setProductSelectorError(null) } }} /><button type="button" aria-label="Создать товар" disabled={!newProductName.trim() || isProductSaving} onClick={() => void createQuickProduct()}>✓</button><button type="button" aria-label="Отменить создание товара" disabled={isProductSaving} onClick={() => { setNewProductForItemId(null); setNewProductName(''); setProductSelectorError(null) }}>✕</button></div> : <button type="button" className="quick-add-product-button" onClick={() => { setNewProductForItemId(productSelectorItemId); setNewProductName(''); setProductSelectorError(null) }}>＋ Новый товар</button>}{productSelectorError && <p role="alert">{productSelectorError}</p>}</div>
      </section></div>}
      {productToast && <div className="app-toast" role="status">{productToast}</div>}
      {tareSelector && <div className="history-sheet-backdrop picker-backdrop tare-selector-backdrop" onClick={() => setTareSelector(null)}><section className="history-sheet picker-sheet tare-selector-sheet" role="dialog" aria-modal="true" aria-labelledby="tare-selector-title" onClick={(event) => event.stopPropagation()}>
        <header className="picker-sheet-header"><h2 id="tare-selector-title">{customTareFormOpen ? 'Своя тара' : 'Тип тары'}</h2><button type="button" aria-label="Закрыть выбор тары" title="Закрыть" onClick={() => setTareSelector(null)}>×</button></header>
        {customTareFormOpen ? <>
          <label>Название <small>необязательно</small><input data-operation-input-mode="true" maxLength={120} value={newTareName} onChange={(event) => { setNewTareName(event.target.value); setTareFormError(null) }} placeholder="Например, Поддон" /></label>
          <label>Вес тары, кг<input data-operation-input-mode="true" type="text" inputMode="decimal" value={newTareWeight} onChange={(event) => { setNewTareWeight(event.target.value); setTareFormError(null) }} placeholder="0" /></label>
          {tareFormError && <p role="alert">{tareFormError}</p>}
          <div className="history-sheet-actions"><button type="button" onClick={() => { setCustomTareFormOpen(false); setTareFormError(null) }}>Назад</button><button type="button" onClick={applyCustomTare}>Применить</button></div>
        </> : <>
          <label className="picker-search"><span>Поиск</span><input type="search" value={tareSearch} onChange={(event) => setTareSearch(event.target.value)} placeholder="Название тары" /></label>
          <div className="tare-selector-options">
            {containerTypes.filter((containerType) => containerType.name.toLocaleLowerCase('ru').includes(tareSearch.trim().toLocaleLowerCase('ru'))).map((containerType) => {
              const selectedWeighing = items.find((item) => item.id === tareSelector.itemId)?.weighings.find((weighing) => weighing.id === tareSelector.weighingId)
              const selectedContainerId = tareSelector.tareId === null
                ? selectedWeighing?.containerTypeId
                : selectedWeighing?.additionalTares.find((tare) => tare.id === tareSelector.tareId)?.containerTypeId
              const selected = selectedContainerId === containerType.id
              return <button type="button" className={selected ? 'selected' : ''} key={containerType.id} onClick={() => { if (tareSelector.tareId === null) updateWeighing(tareSelector.itemId, tareSelector.weighingId, 'containerTypeId', containerType.id); else updateAdditionalTare(tareSelector.itemId, tareSelector.weighingId, tareSelector.tareId, 'containerTypeId', containerType.id); setTareSelector(null) }}><span><strong>{containerType.name}</strong><small>· {formatWeight(containerType.weight)}</small></span>{selected && <span aria-hidden="true">✓</span>}</button>
            })}
            {containerTypes.filter((containerType) => containerType.name.toLocaleLowerCase('ru').includes(tareSearch.trim().toLocaleLowerCase('ru'))).length === 0 && <p className="placeholder-note">Ничего не найдено</p>}
            <button type="button" className="custom-tare-option" onClick={() => { setCustomTareFormOpen(true); setNewTareName(''); setNewTareWeight(''); setTareFormError(null) }}>＋ Своя тара</button>
          </div>
        </>}
      </section></div>}
    </main>
  )

  return editingOperationId
    ? intakePage
    : <div className="app-shell">{intakePage}<BottomNav active="intake" onNavigate={openPrimaryScreen} onPurchase={() => undefined} /></div>
}

export default App
