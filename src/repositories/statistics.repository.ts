import { supabase } from '../lib/supabase'
import { roundMoney, roundWeight } from '../lib/operation-display'

export type StatisticsPeriod = 'today' | 'week' | 'month'

export type OperationStatistics = {
  purchaseWeight: number
  saleWeight: number
  spent: number
  received: number
  operationCount: number
  purchaseCount: number
  saleCount: number
}

export type MoneyDebtSummary = {
  iOwe: number
  owedToMe: number
}

export type ContainerDebtSummary = {
  containerTypeId: string
  containerTypeName: string
  side: 'return' | 'receive'
  quantity: number
}

export type DebtSummary = {
  money: MoneyDebtSummary
  containers: ContainerDebtSummary[]
}

const getPeriodStart = (period: StatisticsPeriod) => {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  if (period === 'week') start.setDate(start.getDate() - 6)
  if (period === 'month') start.setDate(start.getDate() - 29)
  return start
}

export class StatisticsRepository {
  async getOperationStats(period: StatisticsPeriod): Promise<OperationStatistics> {
    const { data, error } = await supabase
      .from('operations')
      .select('type,total_net_weight,total_amount')
      .gte('created_at', getPeriodStart(period).toISOString())

    if (error) throw error

    return data.reduce<OperationStatistics>((result, operation) => {
      result.operationCount += 1
      if (operation.type === 'Purchase') {
        result.purchaseCount += 1
        result.purchaseWeight = roundWeight(result.purchaseWeight + operation.total_net_weight)
        result.spent = roundMoney(result.spent + operation.total_amount)
      } else {
        result.saleCount += 1
        result.saleWeight = roundWeight(result.saleWeight + operation.total_net_weight)
        result.received = roundMoney(result.received + operation.total_amount)
      }
      return result
    }, {
      purchaseWeight: 0,
      saleWeight: 0,
      spent: 0,
      received: 0,
      operationCount: 0,
      purchaseCount: 0,
      saleCount: 0,
    })
  }

  async getDebtSummary(): Promise<DebtSummary> {
    const [moneyResult, containerResult] = await Promise.all([
      supabase.from('client_money_debts').select('side,amount'),
      supabase
        .from('client_container_debts')
        .select('container_type_id,side,quantity,container_type:container_types(name)'),
    ])

    if (moneyResult.error) throw moneyResult.error
    if (containerResult.error) throw containerResult.error

    const money = moneyResult.data.reduce<MoneyDebtSummary>((result, debt) => {
      if (debt.side === 'me') result.iOwe = roundMoney(result.iOwe + debt.amount)
      if (debt.side === 'client') result.owedToMe = roundMoney(result.owedToMe + debt.amount)
      return result
    }, { iOwe: 0, owedToMe: 0 })

    const groupedContainers = new Map<string, ContainerDebtSummary>()
    for (const debt of containerResult.data) {
      if (debt.side !== 'return' && debt.side !== 'receive') continue
      const key = `${debt.container_type_id}:${debt.side}`
      const containerType = debt.container_type as { name: string } | null
      const current = groupedContainers.get(key)
      groupedContainers.set(key, {
        containerTypeId: debt.container_type_id,
        containerTypeName: containerType?.name ?? 'Тара',
        side: debt.side,
        quantity: (current?.quantity ?? 0) + debt.quantity,
      })
    }

    return { money, containers: [...groupedContainers.values()] }
  }
}

export const statisticsRepository = new StatisticsRepository()
