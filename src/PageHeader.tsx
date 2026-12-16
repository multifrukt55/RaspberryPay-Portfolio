import type { ReactNode } from 'react'

export function BackButton({ onClick, label = 'Назад' }: { onClick: () => void; label?: string }) {
  return <button type="button" className="app-back-button" aria-label={label} title={label} onClick={onClick}>←</button>
}

function PageHeader({ title, onBack, actions, className = '' }: {
  title: string
  onBack?: () => void
  actions?: ReactNode
  className?: string
}) {
  return (
    <header className={`page-header ${onBack ? '' : 'page-header-root'} ${className}`.trim()}>
      {onBack && <BackButton onClick={onBack} />}
      <h1>{title}</h1>
      {actions && <div className="page-header-actions">{actions}</div>}
    </header>
  )
}

export default PageHeader
