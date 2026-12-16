import { useEffect, useState } from 'react'
import { formatWeight, roundWeight } from './lib/operation-display'
import PageHeader from './PageHeader'
import { containerTypesRepository } from './repositories/container-types.repository'
import { productsRepository } from './repositories/products.repository'
import type { ContainerType } from './types/container'
import type { Product } from './types/product'

type ReferenceTab = 'products' | 'containers'

const sortReferences = <T extends { name: string }>(rows: T[]) =>
  [...rows].sort((left, right) => left.name.localeCompare(right.name, 'ru'))

const normalizeReferenceName = (name: string) => name.trim().toLocaleLowerCase('ru-RU')

const getSaveError = (error: unknown, fallback: string) => {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String(error.message)
  }
  return fallback
}

function ReferenceData({ onBack, onReferencesChanged }: { onBack: () => void; onReferencesChanged: () => void }) {
  const [tab, setTab] = useState<ReferenceTab>('products')
  const [products, setProducts] = useState<Product[]>([])
  const [containerTypes, setContainerTypes] = useState<ContainerType[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [productEditor, setProductEditor] = useState<Product | null | undefined>(undefined)
  const [productName, setProductName] = useState('')
  const [deletingProduct, setDeletingProduct] = useState<Product | null>(null)
  const [containerEditor, setContainerEditor] = useState<ContainerType | null | undefined>(undefined)
  const [containerName, setContainerName] = useState('')
  const [containerWeight, setContainerWeight] = useState('')
  const [deletingContainer, setDeletingContainer] = useState<ContainerType | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const load = async () => {
    setIsLoading(true)
    setError(null)
    try {
      const [nextProducts, nextContainerTypes] = await Promise.all([
        productsRepository.getAll(),
        containerTypesRepository.getAll(),
      ])
      setProducts(sortReferences(nextProducts))
      setContainerTypes(sortReferences(nextContainerTypes))
    } catch {
      setError('Не удалось загрузить справочник')
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  const openProductEditor = (product: Product | null) => {
    setProductEditor(product)
    setProductName(product?.name ?? '')
    setFormError(null)
  }

  const saveProduct = async () => {
    const name = productName.trim()
    if (!name) {
      setFormError('Введите название')
      return
    }
    if (products.some((product) => product.id !== productEditor?.id && normalizeReferenceName(product.name) === normalizeReferenceName(name))) {
      setFormError('Такой товар уже есть')
      return
    }
    if (isSaving) return
    setIsSaving(true)
    setFormError(null)
    try {
      const saved = productEditor
        ? await productsRepository.update(productEditor.id, { name })
        : await productsRepository.create({ name, archived: false })
      setProducts((current) => sortReferences([...current.filter((item) => item.id !== saved.id), saved]))
      setProductEditor(undefined)
      onReferencesChanged()
    } catch (error) {
      setFormError(getSaveError(error, 'Не удалось сохранить товар'))
    } finally {
      setIsSaving(false)
    }
  }

  const deleteProduct = async () => {
    if (!deletingProduct || isSaving) return
    setIsSaving(true)
    setFormError(null)
    try {
      await productsRepository.delete(deletingProduct.id)
      setProducts((current) => current.filter((item) => item.id !== deletingProduct.id))
      setDeletingProduct(null)
      onReferencesChanged()
    } catch {
      setFormError('Не удалось удалить товар')
    } finally {
      setIsSaving(false)
    }
  }

  const openContainerEditor = (containerType: ContainerType | null) => {
    setContainerEditor(containerType)
    setContainerName(containerType?.name ?? '')
    setContainerWeight(containerType ? String(containerType.weight) : '')
    setFormError(null)
  }

  const saveContainer = async () => {
    const name = containerName.trim()
    const weight = Number(containerWeight.replace(',', '.'))
    if (!name) {
      setFormError('Введите название')
      return
    }
    if (!Number.isFinite(weight) || weight <= 0 || weight > 1000) {
      setFormError('Введите вес больше 0 и не больше 1000 кг')
      return
    }
    if (containerTypes.some((containerType) => containerType.id !== containerEditor?.id && normalizeReferenceName(containerType.name) === normalizeReferenceName(name))) {
      setFormError('Такая тара уже есть')
      return
    }
    if (isSaving) return
    setIsSaving(true)
    setFormError(null)
    try {
      const values = { name, weight: roundWeight(weight), archived: false }
      const saved = containerEditor
        ? await containerTypesRepository.update(containerEditor.id, values)
        : await containerTypesRepository.create(values)
      setContainerTypes((current) => sortReferences([...current.filter((item) => item.id !== saved.id), saved]))
      setContainerEditor(undefined)
      onReferencesChanged()
    } catch (error) {
      setFormError(getSaveError(error, 'Не удалось сохранить тару'))
    } finally {
      setIsSaving(false)
    }
  }

  const deleteContainer = async () => {
    if (!deletingContainer || isSaving) return
    setIsSaving(true)
    setFormError(null)
    try {
      await containerTypesRepository.delete(deletingContainer.id)
      setContainerTypes((current) => current.filter((item) => item.id !== deletingContainer.id))
      setDeletingContainer(null)
      onReferencesChanged()
    } catch {
      setFormError('Не удалось удалить тару')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <main className="shell-page reference-page">
      <PageHeader className="section-page-header" title="Справочник" onBack={onBack} />
      <div className="reference-tabs" aria-label="Раздел справочника">
        <button type="button" className={tab === 'products' ? 'active' : ''} onClick={() => setTab('products')}>Товары</button>
        <button type="button" className={tab === 'containers' ? 'active' : ''} onClick={() => setTab('containers')}>Тара</button>
      </div>
      {isLoading && <p>Загрузка...</p>}
      {error && <p role="alert">{error}</p>}
      {!isLoading && !error && tab === 'products' && (
        <section className="reference-section">
          <div className="reference-heading"><h2>Товары</h2><button type="button" onClick={() => openProductEditor(null)}>+ Добавить товар</button></div>
          <div className="reference-list">{products.map((product) => (
            <div key={product.id}>
              <strong>{product.name}</strong>
              <span className="reference-row-actions">
                <button type="button" aria-label={`Изменить товар ${product.name}`} title="Изменить товар" onClick={() => openProductEditor(product)}>✎</button>
                <button type="button" className="danger-text" aria-label={`Удалить товар ${product.name}`} title="Удалить товар" onClick={() => { setFormError(null); setDeletingProduct(product) }}>🗑</button>
              </span>
            </div>
          ))}</div>
        </section>
      )}
      {!isLoading && !error && tab === 'containers' && (
        <section className="reference-section">
          <div className="reference-heading"><h2>Тара</h2><button type="button" onClick={() => openContainerEditor(null)}>+ Добавить тару</button></div>
          <div className="reference-list">{containerTypes.map((containerType) => (
            <div key={containerType.id}>
              <span><strong>{containerType.name}</strong><small>{formatWeight(containerType.weight)}</small></span>
              <span className="reference-row-actions">
                <button type="button" aria-label={`Изменить тару ${containerType.name}`} title="Изменить тару" onClick={() => openContainerEditor(containerType)}>✎</button>
                <button type="button" className="danger-text" aria-label={`Удалить тару ${containerType.name}`} title="Удалить тару" onClick={() => { setFormError(null); setDeletingContainer(containerType) }}>🗑</button>
              </span>
            </div>
          ))}</div>
        </section>
      )}
      {productEditor !== undefined && <div className="history-sheet-backdrop" onClick={() => setProductEditor(undefined)}><section className="history-sheet compact-reference-sheet" role="dialog" aria-modal="true" aria-labelledby="product-form-title" onClick={(event) => event.stopPropagation()}><h2 id="product-form-title">{productEditor ? 'Изменить товар' : 'Новый товар'}</h2><label>Название<input autoFocus value={productName} onChange={(event) => { setProductName(event.target.value); setFormError(null) }} /></label>{formError && <p role="alert">{formError}</p>}<div className="history-sheet-actions"><button type="button" onClick={() => setProductEditor(undefined)}>Отмена</button><button type="button" disabled={isSaving} onClick={() => void saveProduct()}>{isSaving ? 'Сохранение...' : 'Сохранить'}</button></div></section></div>}
      {deletingProduct && <div className="history-sheet-backdrop" onClick={() => !isSaving && setDeletingProduct(null)}><section className="history-sheet compact-reference-sheet" role="dialog" aria-modal="true" aria-labelledby="product-delete-title" onClick={(event) => event.stopPropagation()}><h2 id="product-delete-title">Удалить товар «{deletingProduct.name}»?</h2><p>Старые операции сохранят этот товар.</p>{formError && <p role="alert">{formError}</p>}<div className="history-sheet-actions"><button type="button" disabled={isSaving} onClick={() => setDeletingProduct(null)}>Отмена</button><button type="button" className="history-delete-confirm" disabled={isSaving} onClick={() => void deleteProduct()}>{isSaving ? 'Удаление...' : 'Удалить'}</button></div></section></div>}
      {containerEditor !== undefined && <div className="history-sheet-backdrop" onClick={() => setContainerEditor(undefined)}><section className="history-sheet compact-reference-sheet" role="dialog" aria-modal="true" aria-labelledby="container-form-title" onClick={(event) => event.stopPropagation()}><h2 id="container-form-title">{containerEditor ? 'Изменить тару' : 'Новая тара'}</h2><label>Название<input autoFocus value={containerName} onChange={(event) => { setContainerName(event.target.value); setFormError(null) }} /></label><label>Вес тары, кг<input type="number" inputMode="decimal" min="0.001" max="1000" step="0.001" value={containerWeight} onChange={(event) => { setContainerWeight(event.target.value); setFormError(null) }} /></label>{formError && <p role="alert">{formError}</p>}<div className="history-sheet-actions"><button type="button" onClick={() => setContainerEditor(undefined)}>Отмена</button><button type="button" disabled={isSaving} onClick={() => void saveContainer()}>{isSaving ? 'Сохранение...' : 'Сохранить'}</button></div></section></div>}
      {deletingContainer && <div className="history-sheet-backdrop" onClick={() => !isSaving && setDeletingContainer(null)}><section className="history-sheet compact-reference-sheet" role="dialog" aria-modal="true" aria-labelledby="container-delete-title" onClick={(event) => event.stopPropagation()}><h2 id="container-delete-title">Удалить тару «{deletingContainer.name}»?</h2><p>Старые операции сохранят эту тару.</p>{formError && <p role="alert">{formError}</p>}<div className="history-sheet-actions"><button type="button" disabled={isSaving} onClick={() => setDeletingContainer(null)}>Отмена</button><button type="button" className="history-delete-confirm" disabled={isSaving} onClick={() => void deleteContainer()}>{isSaving ? 'Удаление...' : 'Удалить'}</button></div></section></div>}
    </main>
  )
}

export default ReferenceData
