import { useEffect, useState, type FormEvent } from 'react'
import { deleteProductImage, uploadProductImage } from '../../api/uploadsApi'
import { DEFAULT_PRODUCT_IMAGE, type Product } from '../../types/product'
import {
  FIXED_CATEGORIES,
  buildProductDescription,
  getCategoryConfig,
  parseProductMetadata,
} from '../../utils/productAttributes'
import './CatalogPage.css'

const copFormatter = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
})

interface MyProductsPageProps {
  accessToken: string
  userName?: string
  role?: string
  bagCount?: number
  onBack?: () => void
  onOpenProfile?: () => void
  onOpenHistory?: () => void
  onOpenCreateProduct?: () => void
  onOpenCart?: () => void
  onOpenModeration?: () => void
  onLogout?: () => void
  onChanged?: () => void
}

async function manageProductRequest(
  path: string,
  accessToken: string,
  method: 'PATCH' | 'DELETE',
  body?: unknown,
) {
  const response = await fetch(path, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  if (response.ok) return
  let message = 'No se pudo completar la operación.'
  try {
    const result = (await response.json()) as { message?: string | string[] }
    if (Array.isArray(result.message)) message = result.message.join(' ')
    else if (result.message) message = result.message
  } catch {
    // Keep default message when response body is empty.
  }
  throw new Error(message)
}

function isUploadedProductImage(imageUrl: string): boolean {
  try {
    const parsed = new URL(imageUrl, window.location.origin)
    return parsed.pathname.startsWith('/uploads/products/')
  } catch {
    return false
  }
}

function ProductManagementCard({
  product,
  accessToken,
  onChanged,
  onFeedback,
}: {
  product: Product
  accessToken: string
  onChanged: () => void
  onFeedback: (message: string, isError?: boolean) => void
}) {
  const initialConfig = getCategoryConfig(product.category)
  const initialParsed = parseProductMetadata(
    product.description,
    product.category,
  )
  const [name, setName] = useState(product.name)
  const [description, setDescription] = useState(initialParsed.cleanDescription)
  const [selectedOptions, setSelectedOptions] = useState<string[]>(
    initialParsed.sizes,
  )
  const [attrPrimary, setAttrPrimary] = useState(
    initialParsed.specs[0]?.value ?? '',
  )
  const [attrSecondary, setAttrSecondary] = useState(
    initialParsed.specs[1]?.value ?? '',
  )
  const [imageUrl, setImageUrl] = useState(
    product.imageUrl || DEFAULT_PRODUCT_IMAGE,
  )
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [categoryId, setCategoryId] = useState(initialConfig.id)
  const [price, setPrice] = useState(String(product.price))
  const [stock, setStock] = useState(String(product.stock))
  const [saving, setSaving] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  const [filePreviewUrl, setFilePreviewUrl] = useState('')

  useEffect(() => {
    if (!imageFile) {
      setFilePreviewUrl('')
      return
    }
    const objectUrl = URL.createObjectURL(imageFile)
    setFilePreviewUrl(objectUrl)
    return () => {
      URL.revokeObjectURL(objectUrl)
    }
  }, [imageFile])

  useEffect(() => {
    const cfg = getCategoryConfig(product.category)
    const parsed = parseProductMetadata(product.description, product.category)
    setName(product.name)
    setDescription(parsed.cleanDescription)
    setSelectedOptions(parsed.sizes)
    setAttrPrimary(parsed.specs[0]?.value ?? '')
    setAttrSecondary(parsed.specs[1]?.value ?? '')
    setImageUrl(product.imageUrl || DEFAULT_PRODUCT_IMAGE)
    setImageFile(null)
    setCategoryId(cfg.id)
    setPrice(String(product.price))
    setStock(String(product.stock))
  }, [product])

  const resetFormFromProduct = () => {
    const cfg = getCategoryConfig(product.category)
    const parsed = parseProductMetadata(product.description, product.category)
    setName(product.name)
    setDescription(parsed.cleanDescription)
    setSelectedOptions(parsed.sizes)
    setAttrPrimary(parsed.specs[0]?.value ?? '')
    setAttrSecondary(parsed.specs[1]?.value ?? '')
    setImageUrl(product.imageUrl || DEFAULT_PRODUCT_IMAGE)
    setImageFile(null)
    setCategoryId(cfg.id)
    setPrice(String(product.price))
    setStock(String(product.stock))
  }

  const currentConfig = getCategoryConfig(categoryId)
  const activePreviewUrl = filePreviewUrl || imageUrl || DEFAULT_PRODUCT_IMAGE
  const isProductActive = product.active !== false
  const stockLevelClass =
    product.stock <= 0 ? 'out' : product.stock <= 3 ? 'low' : ''

  const toggleOption = (opt: string) => {
    setSelectedOptions((prev) =>
      prev.includes(opt) ? prev.filter((item) => item !== opt) : [...prev, opt],
    )
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    onFeedback('')
    try {
      const savedImageUrl = imageFile
        ? await uploadProductImage(accessToken, imageFile)
        : imageUrl.trim() || DEFAULT_PRODUCT_IMAGE

      const attributes: Record<string, string> = {}
      if (attrPrimary.trim()) {
        attributes[currentConfig.primaryField.key] = attrPrimary.trim()
      }
      if (attrSecondary.trim()) {
        attributes[currentConfig.secondaryField.key] = attrSecondary.trim()
      }

      const validSelected = selectedOptions.filter((opt) =>
        currentConfig.options.includes(opt),
      )

      const fullDescription = buildProductDescription(description, {
        categoryName: currentConfig.name,
        selectedOptions: validSelected,
        attributes,
      })

      await manageProductRequest(
        `/api/products/${encodeURIComponent(product.id)}`,
        accessToken,
        'PATCH',
        {
          name: name.trim(),
          description: fullDescription,
          imageUrl: savedImageUrl,
          categoryId: currentConfig.id,
          price: Number(price),
          stock: Number(stock),
        },
      )
      onChanged()
      setIsEditing(false)
      onFeedback(`Cambios guardados en "${name.trim()}".`)
      if (
        product.imageUrl &&
        isUploadedProductImage(product.imageUrl) &&
        product.imageUrl !== savedImageUrl
      ) {
        const deleted = await deleteProductImage(
          accessToken,
          product.id,
          product.imageUrl,
        )
        if (!deleted) {
          onFeedback(
            'El producto se guardó; la imagen anterior se conserva porque aún está en uso.',
          )
        }
      }
    } catch (error) {
      onFeedback(
        error instanceof Error
          ? error.message
          : 'No se pudo actualizar el producto.',
        true,
      )
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (
      !window.confirm(`¿Eliminar el producto "${product.name}" del catálogo?`)
    )
      return
    setSaving(true)
    onFeedback('')
    try {
      if (product.imageUrl && isUploadedProductImage(product.imageUrl)) {
        await manageProductRequest(
          `/api/products/${encodeURIComponent(product.id)}`,
          accessToken,
          'PATCH',
          { imageUrl: DEFAULT_PRODUCT_IMAGE },
        )
        onChanged()
        await deleteProductImage(accessToken, product.id, product.imageUrl)
      }
      await manageProductRequest(
        `/api/products/${encodeURIComponent(product.id)}`,
        accessToken,
        'DELETE',
      )
      onChanged()
      onFeedback(`Producto "${product.name}" eliminado del catálogo.`)
    } catch (error) {
      onFeedback(
        error instanceof Error
          ? error.message
          : 'No se pudo eliminar el producto.',
        true,
      )
    } finally {
      setSaving(false)
    }
  }

  async function restore() {
    setSaving(true)
    onFeedback('')
    try {
      await manageProductRequest(
        `/api/products/${encodeURIComponent(product.id)}/restore`,
        accessToken,
        'PATCH',
      )
      onChanged()
      onFeedback(`Producto "${product.name}" reactivado en el catálogo.`)
    } catch (error) {
      onFeedback(
        error instanceof Error
          ? error.message
          : 'No se pudo reactivar el producto.',
        true,
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <article
      className={`uv-mp-card ${isEditing ? 'editing' : ''} ${!isProductActive ? 'inactive-card' : ''}`}
    >
      {/* Compact Overview Row */}
      <div className="uv-mp-row">
        <img
          src={product.imageUrl || DEFAULT_PRODUCT_IMAGE}
          alt={product.name}
          className="uv-mp-thumb"
          onError={(event) => {
            if (
              event.currentTarget.src !==
              new URL(DEFAULT_PRODUCT_IMAGE, window.location.href).href
            ) {
              event.currentTarget.src = DEFAULT_PRODUCT_IMAGE
            }
          }}
        />

        <div className="uv-mp-info">
          <div className="uv-mp-title-row">
            <h3 className="uv-mp-title">{product.name}</h3>
            <span className="uv-mp-cat-pill">{initialConfig.name}</span>
            <span
              className={`uv-status-badge ${isProductActive ? 'active' : 'inactive'}`}
            >
              {isProductActive ? 'Publicado' : 'Eliminado'}
            </span>
          </div>

          {initialParsed.cleanDescription ? (
            <p className="uv-mp-desc-snippet">
              {initialParsed.cleanDescription}
            </p>
          ) : null}

          {(initialParsed.sizes.length > 0 ||
            initialParsed.specs.length > 0) && (
            <div className="uv-mp-tags-inline">
              {initialParsed.sizes.length > 0 && (
                <span>
                  {initialConfig.optionLabel}: {initialParsed.sizes.join(', ')}
                </span>
              )}
              {initialParsed.specs.map((spec) => (
                <span key={spec.label}>
                  · {spec.label}: {spec.value}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="uv-mp-metrics">
          <span className="uv-mp-price">
            {copFormatter.format(product.price)}
          </span>
          <span className={`uv-mp-stock-pill ${stockLevelClass}`}>
            {product.stock <= 0 ? 'Sin stock' : `${product.stock} uds.`}
          </span>
        </div>

        <div className="uv-mp-actions">
          {isProductActive ? (
            <>
              <button
                className="uv-crud-btn secondary"
                type="button"
                disabled={saving}
                onClick={() => {
                  if (isEditing) {
                    resetFormFromProduct()
                    setIsEditing(false)
                  } else {
                    setIsEditing(true)
                  }
                }}
              >
                {isEditing ? 'Cerrar' : 'Editar'}
              </button>
              <button
                className="uv-crud-btn danger"
                type="button"
                disabled={saving}
                onClick={() => void remove()}
              >
                Eliminar
              </button>
            </>
          ) : (
            <button
              className="uv-crud-btn secondary"
              type="button"
              disabled={saving}
              onClick={() => void restore()}
            >
              Reactivar
            </button>
          )}
        </div>
      </div>

      {/* Expandable Inline Editor */}
      {isEditing && isProductActive && (
        <form
          className="uv-mp-editor"
          onSubmit={(event) => void save(event)}
        >
          <div className="uv-crud-grid-2">
            <label className="uv-crud-field">
              <span>Nombre del producto</span>
              <input
                required
                maxLength={120}
                disabled={saving}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label className="uv-crud-field">
              <span>Categoría oficial</span>
              <select
                required
                disabled={saving}
                value={categoryId}
                onChange={(event) => {
                  setCategoryId(event.target.value)
                  setSelectedOptions([])
                }}
              >
                {FIXED_CATEGORIES.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="uv-crud-field">
            <span>Descripción principal</span>
            <textarea
              maxLength={800}
              rows={2}
              disabled={saving}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>

          {/* Dynamic Category Characteristics Chips */}
          <div className="uv-crud-field">
            <span>{currentConfig.optionLabel}</span>
            <div className="uv-size-chips-row">
              {currentConfig.options.map((opt) => {
                const active = selectedOptions.includes(opt)
                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={saving}
                    className={`uv-size-chip ${active ? 'active' : ''}`}
                    onClick={() => toggleOption(opt)}
                  >
                    {opt}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="uv-crud-grid-2">
            <label className="uv-crud-field">
              <span>{currentConfig.primaryField.label}</span>
              <input
                maxLength={120}
                disabled={saving}
                value={attrPrimary}
                placeholder={currentConfig.primaryField.placeholder}
                onChange={(e) => setAttrPrimary(e.target.value)}
              />
            </label>
            <label className="uv-crud-field">
              <span>{currentConfig.secondaryField.label}</span>
              <input
                maxLength={120}
                disabled={saving}
                value={attrSecondary}
                placeholder={currentConfig.secondaryField.placeholder}
                onChange={(e) => setAttrSecondary(e.target.value)}
              />
            </label>
          </div>

          <div className="uv-crud-grid-2">
            <label className="uv-crud-field">
              <span>Precio (COP)</span>
              <input
                required
                type="number"
                min="1"
                step="1"
                disabled={saving}
                value={price}
                onChange={(event) => setPrice(event.target.value)}
              />
            </label>
            <label className="uv-crud-field">
              <span>Existencias disponibles</span>
              <input
                required
                type="number"
                min="0"
                step="1"
                disabled={saving}
                value={stock}
                onChange={(event) => setStock(event.target.value)}
              />
            </label>
          </div>

          {/* Image Preview & Upload Row */}
          <div className="uv-mp-editor-image-row">
            <img
              src={activePreviewUrl}
              alt={name || product.name}
              className="uv-mp-editor-preview"
              onError={(event) => {
                if (
                  event.currentTarget.src !==
                  new URL(DEFAULT_PRODUCT_IMAGE, window.location.href).href
                ) {
                  event.currentTarget.src = DEFAULT_PRODUCT_IMAGE
                }
              }}
            />
            <div className="uv-mp-editor-image-controls">
              <label className="uv-crud-field">
                <span>URL de imagen</span>
                <input
                  disabled={saving || Boolean(imageFile)}
                  value={imageUrl}
                  onChange={(event) => setImageUrl(event.target.value)}
                />
              </label>
              <div className="uv-mp-editor-upload-actions">
                <label className="uv-crud-btn secondary">
                  <span>
                    {imageFile
                      ? `Archivo: ${imageFile.name}`
                      : 'Reemplazar imagen'}
                  </span>
                  <input
                    className="uv-file-upload-input"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={saving}
                    onChange={(event) =>
                      setImageFile(event.target.files?.[0] ?? null)
                    }
                  />
                </label>
                {imageFile && (
                  <button
                    className="uv-crud-btn ghost"
                    type="button"
                    disabled={saving}
                    onClick={() => setImageFile(null)}
                  >
                    Quitar archivo
                  </button>
                )}
                <button
                  className="uv-crud-btn ghost"
                  type="button"
                  disabled={
                    saving ||
                    (imageUrl === DEFAULT_PRODUCT_IMAGE && !imageFile)
                  }
                  onClick={() => {
                    setImageUrl(DEFAULT_PRODUCT_IMAGE)
                    setImageFile(null)
                  }}
                >
                  Usar imagen por defecto
                </button>
              </div>
            </div>
          </div>

          <div className="uv-mp-editor-footer">
            <button
              className="uv-crud-btn ghost"
              type="button"
              disabled={saving}
              onClick={() => {
                resetFormFromProduct()
                setIsEditing(false)
              }}
            >
              Cancelar
            </button>
            <button
              className="uv-crud-btn primary"
              type="submit"
              disabled={saving}
            >
              {saving ? 'Guardando…' : 'Guardar cambios'}
            </button>
          </div>
        </form>
      )}
    </article>
  )
}

type StatusFilter = 'all' | 'active' | 'inactive'

function MyProductsPage({
  accessToken,
  userName = 'Usuario',
  role = 'ESTUDIANTE',
  bagCount = 0,
  onBack,
  onOpenProfile,
  onOpenHistory,
  onOpenCreateProduct,
  onOpenCart,
  onOpenModeration,
  onLogout,
  onChanged,
}: MyProductsPageProps) {
  const [managedProducts, setManagedProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [feedback, setFeedback] = useState<{
    text: string
    isError: boolean
  } | null>(null)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')

  const isAdmin = role === 'ADMINISTRATIVO' || role === 'ADMINISTRADOR'
  const roleLabel = isAdmin
    ? 'Administrador'
    : role === 'DOCENTE'
      ? 'Docente'
      : 'Estudiante'

  async function refreshManagedProducts() {
    try {
      const response = await fetch('/api/products/manage', {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      if (!response.ok) {
        const result = (await response.json()) as { message?: string }
        throw new Error(
          result.message || 'No se pudieron consultar tus productos.',
        )
      }
      const result = (await response.json()) as unknown
      if (!Array.isArray(result))
        throw new Error('La respuesta de productos no es válida.')
      setManagedProducts(result as Product[])
      setLoadError('')
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : 'No se pudieron consultar tus productos.'
      setLoadError(msg)
    }
  }

  useEffect(() => {
    let active = true
    setLoading(true)
    fetch('/api/products/manage', {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
      .then(async (response) => {
        const data = (await response.json()) as unknown
        if (!response.ok)
          throw new Error('No se pudieron consultar tus productos.')
        if (!Array.isArray(data))
          throw new Error('La respuesta de productos no es válida.')
        if (active) {
          setManagedProducts(data as Product[])
          setLoadError('')
        }
      })
      .catch((error: unknown) => {
        if (!active) return
        setLoadError(
          error instanceof Error
            ? error.message
            : 'No se pudo cargar tu inventario.',
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [accessToken])

  const activeCount = managedProducts.filter((p) => p.active !== false).length
  const inactiveCount = managedProducts.length - activeCount
  const totalUnitsInStock = managedProducts
    .filter((p) => p.active !== false)
    .reduce((sum, p) => sum + (p.stock || 0), 0)

  const normalizedQuery = searchQuery.trim().toLowerCase()
  const filteredProducts = managedProducts.filter((product) => {
    if (statusFilter === 'active' && product.active === false) return false
    if (statusFilter === 'inactive' && product.active !== false) return false
    if (normalizedQuery) {
      const catName = getCategoryConfig(product.category).name.toLowerCase()
      return (
        product.name.toLowerCase().includes(normalizedQuery) ||
        catName.includes(normalizedQuery)
      )
    }
    return true
  })

  return (
    <div className="uv-catalog-page">
      {/* Unified Top Header */}
      <header className="uv-catalog-header">
        <button type="button" className="uv-header-brand" onClick={onBack}>
          <img
            src="/assets/univalle-logo.png"
            alt="Logo Universidad del Valle"
            className="uv-header-logo-img"
          />
          <span className="uv-header-title">TIENDA UNIVALLE</span>
        </button>

        <div className="uv-header-center">
          <button type="button" className="uv-header-tab" onClick={onBack}>
            CATÁLOGO
          </button>
          {onOpenProfile && (
            <button
              type="button"
              className="uv-header-tab"
              onClick={onOpenProfile}
            >
              MI PERFIL
            </button>
          )}
          {onOpenHistory && (
            <button
              type="button"
              className="uv-header-tab"
              onClick={onOpenHistory}
            >
              HISTORIAL
            </button>
          )}
          <button type="button" className="uv-header-tab active">
            MIS PRODUCTOS
          </button>
          {onOpenCreateProduct && (
            <button
              type="button"
              className="uv-header-tab"
              onClick={onOpenCreateProduct}
            >
              CREAR PRODUCTO
            </button>
          )}
          {isAdmin && onOpenModeration && (
            <button
              type="button"
              className="uv-header-tab"
              onClick={onOpenModeration}
            >
              MODERACIÓN
            </button>
          )}
        </div>

        <div className="uv-header-right">
          <span className={`uv-role-pill ${isAdmin ? 'admin' : ''}`}>
            {roleLabel} · {userName}
          </span>

          {onOpenProfile && (
            <button
              type="button"
              className="uv-header-icon-btn"
              onClick={onOpenProfile}
              aria-label="Mi perfil"
              title="Mi perfil y direcciones"
            >
              <svg
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
            </button>
          )}

          {onOpenCart && (
            <button
              type="button"
              className="uv-header-bag-btn"
              onClick={onOpenCart}
              aria-label={`Ver carrito con ${bagCount} artículos`}
              title="Abrir carrito de compras"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <path d="M16 10a4 4 0 0 1-8 0" />
              </svg>
              {bagCount > 0 ? (
                <span className="uv-header-bag-count">{bagCount}</span>
              ) : (
                <span className="uv-header-bag-dot" />
              )}
            </button>
          )}

          {onLogout && (
            <button type="button" className="uv-header-link" onClick={onLogout}>
              CERRAR SESIÓN
            </button>
          )}
        </div>
      </header>

      <main className="uv-catalog-main">
        {/* Hero Header */}
        <div className="uv-subpage-hero">
          <div>
            <p className="uv-subpage-eyebrow">
              Inventario de mi tienda · {roleLabel}
            </p>
            <h1 className="uv-subpage-title">Mis productos</h1>
            <p className="uv-subpage-desc">
              Administra tus publicaciones, revisa existencias y edita precios,
              imágenes o características cuando lo necesites.
            </p>
          </div>
          {onOpenCreateProduct && (
            <button
              type="button"
              className="uv-crud-btn primary"
              onClick={onOpenCreateProduct}
            >
              + Nuevo producto
            </button>
          )}
        </div>

        {/* Calm Neutral KPI Strip */}
        <div className="uv-kpi-strip">
          <div className="uv-kpi-card">
            <div className="uv-kpi-card-top">
              <span className="uv-kpi-label">Total productos</span>
              <span className="uv-kpi-dot slate" />
            </div>
            <strong className="uv-kpi-value">{managedProducts.length}</strong>
            <span className="uv-kpi-sub">Registrados en tu tienda</span>
          </div>

          <div className="uv-kpi-card">
            <div className="uv-kpi-card-top">
              <span className="uv-kpi-label">Publicados activos</span>
              <span className="uv-kpi-dot emerald" />
            </div>
            <strong className="uv-kpi-value">{activeCount}</strong>
            <span className="uv-kpi-sub">
              {inactiveCount}{' '}
              {inactiveCount === 1 ? 'eliminado o inactivo' : 'eliminados o inactivos'}
            </span>
          </div>

          <div className="uv-kpi-card">
            <div className="uv-kpi-card-top">
              <span className="uv-kpi-label">Unidades en inventario</span>
              <span className="uv-kpi-dot" />
            </div>
            <strong className="uv-kpi-value">{totalUnitsInStock}</strong>
            <span className="uv-kpi-sub">Disponibles para venta</span>
          </div>
        </div>

        {/* Filter & Search Toolbar (Harmonized with CatalogPage segmented bar) */}
        <div className="uv-mp-toolbar">
          <div className="uv-segmented-control" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'all'}
              className={`uv-segment-btn ${statusFilter === 'all' ? 'active' : ''}`}
              onClick={() => setStatusFilter('all')}
            >
              Todos ({managedProducts.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'active'}
              className={`uv-segment-btn ${statusFilter === 'active' ? 'active' : ''}`}
              onClick={() => setStatusFilter('active')}
            >
              Publicados ({activeCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'inactive'}
              className={`uv-segment-btn ${statusFilter === 'inactive' ? 'active' : ''}`}
              onClick={() => setStatusFilter('inactive')}
            >
              Eliminados ({inactiveCount})
            </button>
          </div>

          <div className="uv-mp-search-wrap">
            <svg
              className="uv-mp-search-icon"
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="search"
              className="uv-mp-search-input"
              placeholder="Buscar por nombre o categoría..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
          </div>
        </div>

        {feedback && feedback.text && (
          <div
            className={`uv-crud-feedback ${feedback.isError ? 'error' : ''}`}
            role={feedback.isError ? 'alert' : 'status'}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              className="uv-crud-feedback-close"
              onClick={() => setFeedback(null)}
            >
              ✕
            </button>
          </div>
        )}

        <section className="uv-crud-section">
          {loading ? (
            <div className="uv-empty-catalog">
              <strong>Cargando tus productos...</strong>
            </div>
          ) : loadError ? (
            <p className="uv-crud-empty" role="alert">
              {loadError}
            </p>
          ) : filteredProducts.length === 0 ? (
            <div className="uv-empty-catalog">
              <strong>
                {managedProducts.length === 0
                  ? 'Aún no has publicado productos en tu tienda'
                  : 'No se encontraron productos con este filtro'}
              </strong>
              <p>
                {managedProducts.length === 0
                  ? 'Usa el botón "+ Nuevo producto" para publicar tu primer artículo en el catálogo.'
                  : 'Prueba cambiando el estado o limpiando la búsqueda.'}
              </p>
            </div>
          ) : (
            <div className="uv-mp-list">
              {filteredProducts.map((product) => (
                <ProductManagementCard
                  key={product.id}
                  product={product}
                  accessToken={accessToken}
                  onChanged={() => {
                    onChanged?.()
                    void refreshManagedProducts()
                  }}
                  onFeedback={(text, isError = false) =>
                    setFeedback(text ? { text, isError } : null)
                  }
                />
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  )
}

export default MyProductsPage
