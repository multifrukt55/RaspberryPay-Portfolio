import { useEffect, useState } from 'react'
import { useAppIdentity } from './AppIdentity'
import { formatMoney, formatWeight } from './lib/operation-display'
import PageHeader from './PageHeader'
import {
  statisticsRepository,
  type DebtSummary,
  type OperationStatistics,
  type StatisticsPeriod,
} from './repositories/statistics.repository'

const emptyStats: OperationStatistics = {
  purchaseWeight: 0,
  saleWeight: 0,
  spent: 0,
  received: 0,
  operationCount: 0,
  purchaseCount: 0,
  saleCount: 0,
}

const emptyDebts: DebtSummary = {
  money: { iOwe: 0, owedToMe: 0 },
  containers: [],
}

function Statistics({ onBack }: { onBack: () => void }) {
  const { currency } = useAppIdentity()
  const [period, setPeriod] = useState<StatisticsPeriod>('today')
  const [stats, setStats] = useState(emptyStats)
  const [debts, setDebts] = useState(emptyDebts)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const load = async () => {
      setIsLoading(true)
      setError(null)
      try {
        const [nextStats, nextDebts] = await Promise.all([
          statisticsRepository.getOperationStats(period),
          statisticsRepository.getDebtSummary(),
        ])
        if (!active) return
        setStats(nextStats)
        setDebts(nextDebts)
      } catch {
        if (active) setError('Не удалось загрузить статистику')
      } finally {
        if (active) setIsLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [period])

  return (
    <main className="shell-page statistics-page">
      <PageHeader className="section-page-header" title="Статистика" onBack={onBack} />
      <div className="statistics-periods" aria-label="Период статистики">
        <button type="button" className={period === 'today' ? 'active' : ''} onClick={() => setPeriod('today')}>Сегодня</button>
        <button type="button" className={period === 'week' ? 'active' : ''} onClick={() => setPeriod('week')}>7 дней</button>
        <button type="button" className={period === 'month' ? 'active' : ''} onClick={() => setPeriod('month')}>30 дней</button>
      </div>
      {isLoading && <p>Загрузка...</p>}
      {error && <p role="alert">{error}</p>}
      {!isLoading && !error && (
        <>
          <section className="statistics-metrics" aria-label="Показатели операций">
            <div><span>Принято</span><strong>{formatWeight(stats.purchaseWeight)}</strong></div>
            <div><span>Продано</span><strong>{formatWeight(stats.saleWeight)}</strong></div>
            <div><span>Потрачено</span><strong>{formatMoney(stats.spent, currency)}</strong></div>
            <div><span>Получено</span><strong>{formatMoney(stats.received, currency)}</strong></div>
          </section>
          <section className="dashboard-card statistics-counts">
            <h2>Операции</h2>
            <div><span>Всего</span><strong>{stats.operationCount}</strong></div>
            <div><span>Приёмки</span><strong>{stats.purchaseCount}</strong></div>
            <div><span>Продажи</span><strong>{stats.saleCount}</strong></div>
          </section>
          <section className="dashboard-card debt-summary">
            <h2>Текущие долги</h2>
            <h3>Деньги</h3>
            <div><span>Я должен</span><strong>{formatMoney(debts.money.iOwe, currency)}</strong></div>
            <div><span>Мне должны</span><strong>{formatMoney(debts.money.owedToMe, currency)}</strong></div>
            <h3>Тара</h3>
            {debts.containers.length === 0 ? <p className="placeholder-note">Нет долгов по таре</p> : debts.containers.map((debt) => (
              <div key={`${debt.containerTypeId}:${debt.side}`}><span>{debt.side === 'return' ? 'Вернуть' : 'Получить'} · {debt.containerTypeName}</span><strong>{debt.quantity} шт.</strong></div>
            ))}
          </section>
        </>
      )}
    </main>
  )
}

export default Statistics
