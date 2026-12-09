import { useEffect, useState, type FormEvent } from 'react'
import { uploadProductImage } from '../../api/uploadsApi'
import { DEFAULT_PRODUCT_IMAGE } from '../../types/product'
import {
  FIXED_CATEGORIES,
  buildProductDescription,
  getCategoryConfig,
} from '../../utils/productAttributes'
import './CatalogPage.css'

const copFormatter = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
})

export interface CatalogCategory {
  id: string
  name: string
  description: string
  profileId?: string
  active?: boolean
}

interface AdminCatalogPanelProps {
  accessToken: string
  userName?: string
  role?: string
  bagCount?: number
  onBack?: () => void
  onOpenProfile?: () => void
  onOpenHistory?: () => void
  onOpenMyProducts?: () => void
  onOpenCart?: () => void
  onOpenModeration?: () => void
  onLogout?: () => void
  onChanged?: () => void
}

function AdminCatalogPanel({
  accessToken,
  userName = 'Usuario',
  role = 'ADMINISTRATIVO',
  bagCount = 0,
  onBack,
  onOpenProfile,
  onOpenHistory,
  onOpenMyProducts,
  onOpenCart,
  onOpenModeration,
  onLogout,
  onChanged,
}: AdminCatalogPanelProps) {
  const [productName, setProductName] = useState('')
  const [productDescription, setProductDescription] = useState('')
  const [productImage, setProductImage] = useState('')
  const [productImageFile, setProductImageFile] = useState<File | null>(null)
  const [productCategoryId, setProductCategoryId] = useState(
    FIXED_CATEGORIES[0].id,
  )
  const [productPrice, setProductPrice] = useState('')
  const [productStock, setProductStock] = useState('')

  // Dynamic category-dependent options for product creation
  const [selectedOptions, setSelectedOptions] = useState<string[]>([])
  const [newAttrPrimary, setNewAttrPrimary] = useState('')
  const [newAttrSecondary, setNewAttrSecondary] = useState('')

  const [message, setMessage] = useState('')
  const [isError, setIsError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [filePreviewUrl, setFilePreviewUrl] = useState('')
  const [previewFailed, setPreviewFailed] = useState(false)

  useEffect(() => {
    if (!productImageFile) {
      setFilePreviewUrl('')
      return
    }
    const objectUrl = URL.createObjectURL(productImageFile)
    setFilePreviewUrl(objectUrl)
    setPreviewFailed(false)
    return () => {
      URL.revokeObjectURL(objectUrl)
    }
  }, [productImageFile])

  const previewImageSrc = filePreviewUrl || productImage.trim()
  const numericPrice = Number(productPrice)
  const numericStock = Number(productStock)

  const isAdmin = role === 'ADMINISTRATIVO' || role === 'ADMINISTRADOR'
  const roleLabel = isAdmin
    ? 'Administrador'
    : role === 'DOCENTE'
      ? 'Docente'
      : 'Estudiante'

  const activeCategoryConfig = getCategoryConfig(productCategoryId)

  const handleToggleNewOption = (option: string) => {
    setSelectedOptions((prev) =>
      prev.includes(option)
        ? prev.filter((item) => item !== option)
        : [...prev, option],
    )
  }

  async function createProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setMessage('')
    setIsError(false)
    try {
      const imageUrl = productImageFile
        ? await uploadProductImage(accessToken, productImageFile)
        : productImage.trim() || DEFAULT_PRODUCT_IMAGE

      const attributes: Record<string, string> = {}
      if (newAttrPrimary.trim()) {
        attributes[activeCategoryConfig.primaryField.key] =
          newAttrPrimary.trim()
      }
      if (newAttrSecondary.trim()) {
        attributes[activeCategoryConfig.secondaryField.key] =
          newAttrSecondary.trim()
      }

      const validSelected = selectedOptions.filter((opt) =>
        activeCategoryConfig.options.includes(opt),
      )

      const fullDescription = buildProductDescription(productDescription, {
        categoryName: activeCategoryConfig.name,
        selectedOptions: validSelected,
        attributes,
      })

      const response = await fetch('/api/products', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: productName.trim(),
          description: fullDescription,
          imageUrl,
          categoryId: activeCategoryConfig.id,
          price: Number(productPrice),
          stock: Number(productStock),
        }),
      })
      if (!response.ok) {
        const result = (await response.json()) as {
          message?: string | string[]
        }
        throw new Error(
          Array.isArray(result.message)
            ? result.message.join(' ')
            : result.message || 'No se pudo publicar el producto.',
        )
      }
      setProductName('')
      setProductDescription('')
      setProductImage('')
      setProductImageFile(null)
      setProductPrice('')
      setProductStock('')
      setSelectedOptions([])
      setNewAttrPrimary('')
      setNewAttrSecondary('')
      setMessage('Producto publicado exitosamente en el catálogo.')
      setIsError(false)
      onChanged?.()
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo publicar el producto.',
      )
      setIsError(true)
    } finally {
      setSaving(false)
    }
  }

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
          {onOpenMyProducts && (
            <button
              type="button"
              className="uv-header-tab"
              onClick={onOpenMyProducts}
            >
              MIS PRODUCTOS
            </button>
          )}
          <button type="button" className="uv-header-tab active">
            CREAR PRODUCTO
          </button>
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
        {/* Page Header Banner */}
        <div className="uv-subpage-hero">
          <div>
            <p className="uv-subpage-eyebrow">
              Nueva publicación · {roleLabel}
            </p>
            <h1 id="admin-catalog-title" className="uv-subpage-title">
              Crear producto
            </h1>
            <p className="uv-subpage-desc">
              Completa la información de tu artículo, elige su categoría oficial
              y revisa cómo se verá antes de publicarlo en el catálogo.
            </p>
          </div>
          {onOpenMyProducts && (
            <button
              type="button"
              className="uv-crud-btn secondary"
              onClick={onOpenMyProducts}
            >
              Ver mis productos →
            </button>
          )}
        </div>

        {message && (
          <div
            className={`uv-crud-feedback ${isError ? 'error' : ''}`}
            role={isError ? 'alert' : 'status'}
          >
            <span>{message}</span>
            <div className="uv-crud-row-actions">
              {!isError && onOpenMyProducts && (
                <button
                  type="button"
                  className="uv-detail-go-cart"
                  onClick={onOpenMyProducts}
                >
                  Ir a Mis Productos →
                </button>
              )}
              <button
                type="button"
                className="uv-crud-feedback-close"
                onClick={() => setMessage('')}
              >
                ✕
              </button>
            </div>
          </div>
        )}

        {/* Two-Column Remodeled Product Creation Layout */}
        <form className="uv-create-layout" onSubmit={createProduct}>
          {/* Left Column: Structured Form Cards */}
          <div className="uv-create-main-col">
            {/* Card 1: Basic Information */}
            <section className="uv-crud-card">
              <div className="uv-crud-card-header">
                <div className="uv-section-title-group">
                  <h2>Información básica</h2>
                  <p>Nombre claro y descripción útil para los compradores</p>
                </div>
              </div>

              <label className="uv-crud-field">
                <span>Nombre del producto</span>
                <input
                  required
                  maxLength={120}
                  placeholder={
                    activeCategoryConfig.template === 'clothing'
                      ? 'Ej. Camiseta Oficial Univalle 2026'
                      : activeCategoryConfig.template === 'accessories'
                        ? 'Ej. Cadena en Oro / Gorra Univalle'
                        : activeCategoryConfig.template === 'books'
                          ? 'Ej. Cálculo Diferencial · Editorial UV'
                          : activeCategoryConfig.template === 'food'
                            ? 'Ej. Brownie Artesanal de Chocolate'
                            : activeCategoryConfig.template === 'drink'
                              ? 'Ej. Café Helado de Origen'
                              : 'Nombre descriptivo del producto'
                  }
                  value={productName}
                  onChange={(event) => setProductName(event.target.value)}
                />
              </label>

              <label className="uv-crud-field">
                <span>Descripción detallada</span>
                <textarea
                  maxLength={800}
                  rows={3}
                  placeholder="Describe características, estado, materiales o detalles de entrega en campus..."
                  value={productDescription}
                  onChange={(event) => setProductDescription(event.target.value)}
                />
              </label>
            </section>

            {/* Card 2: Category & Specifications */}
            <section className="uv-crud-card">
              <div className="uv-crud-card-header">
                <div className="uv-section-title-group">
                  <h2>Categoría y especificaciones</h2>
                  <p>
                    Las opciones se adaptan automáticamente según la categoría
                  </p>
                </div>
              </div>

              <label className="uv-crud-field">
                <span>Categoría oficial</span>
                <select
                  required
                  value={productCategoryId}
                  onChange={(event) => {
                    setProductCategoryId(event.target.value)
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

              <div className="uv-category-hint-bar">
                <span>
                  <strong>{activeCategoryConfig.name}:</strong>{' '}
                  {activeCategoryConfig.description}
                </span>
              </div>

              {/* Category-Specific Dynamic Characteristic Chips */}
              <div className="uv-crud-dynamic-box">
                <span className="uv-crud-dynamic-title">
                  {activeCategoryConfig.optionLabel}
                </span>
                <div className="uv-size-chips-row">
                  {activeCategoryConfig.options.map((opt) => {
                    const isSelected = selectedOptions.includes(opt)
                    return (
                      <button
                        key={opt}
                        type="button"
                        className={`uv-size-chip ${isSelected ? 'active' : ''}`}
                        onClick={() => handleToggleNewOption(opt)}
                      >
                        {opt}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="uv-crud-grid-2">
                <label className="uv-crud-field">
                  <span>{activeCategoryConfig.primaryField.label}</span>
                  <input
                    maxLength={100}
                    placeholder={activeCategoryConfig.primaryField.placeholder}
                    value={newAttrPrimary}
                    onChange={(e) => setNewAttrPrimary(e.target.value)}
                  />
                </label>
                <label className="uv-crud-field">
                  <span>{activeCategoryConfig.secondaryField.label}</span>
                  <input
                    maxLength={100}
                    placeholder={
                      activeCategoryConfig.secondaryField.placeholder
                    }
                    value={newAttrSecondary}
                    onChange={(e) => setNewAttrSecondary(e.target.value)}
                  />
                </label>
              </div>
            </section>

            {/* Card 3: Price & Inventory */}
            <section className="uv-crud-card">
              <div className="uv-crud-card-header">
                <div className="uv-section-title-group">
                  <h2>Precio e inventario</h2>
                  <p>Define el valor en pesos colombianos y las unidades</p>
                </div>
              </div>

              <div className="uv-crud-grid-2">
                <label className="uv-crud-field">
                  <span>Precio (COP)</span>
                  <input
                    required
                    type="number"
                    min="1"
                    step="1"
                    placeholder="45000"
                    value={productPrice}
                    onChange={(event) => setProductPrice(event.target.value)}
                  />
                  {productPrice && numericPrice > 0 && (
                    <span className="uv-price-helper">
                      Se mostrará como {copFormatter.format(numericPrice)}
                    </span>
                  )}
                </label>

                <label className="uv-crud-field">
                  <span>Existencias disponibles (stock)</span>
                  <input
                    required
                    type="number"
                    min="0"
                    step="1"
                    placeholder="10"
                    value={productStock}
                    onChange={(event) => setProductStock(event.target.value)}
                  />
                </label>
              </div>
            </section>
          </div>

          {/* Right Sticky Column: Image Uploader & Live Catalog Preview */}
          <aside className="uv-create-side-col">
            <section className="uv-crud-card">
              <div className="uv-crud-card-header">
                <div className="uv-section-title-group">
                  <h2>Imagen del producto</h2>
                  <p>Sube un archivo o enlaza una URL</p>
                </div>
              </div>

              <div className="uv-image-preview-frame">
                {previewImageSrc && !previewFailed ? (
                  <>
                    <img
                      src={previewImageSrc}
                      alt={productName || 'Vista previa del producto'}
                      onError={() => setPreviewFailed(true)}
                    />
                    <button
                      type="button"
                      className="uv-image-clear-btn"
                      onClick={() => {
                        setProductImageFile(null)
                        setProductImage('')
                        setPreviewFailed(false)
                      }}
                    >
                      Quitar
                    </button>
                  </>
                ) : (
                  <div className="uv-image-preview-placeholder">
                    <svg
                      width="32"
                      height="32"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <rect x="3" y="3" width="18" height="18" rx="3" />
                      <circle cx="8.5" cy="8.5" r="1.5" />
                      <polyline points="21 15 16 10 5 21" />
                    </svg>
                    <span>
                      Sin imagen seleccionada · Se usará la imagen por defecto
                    </span>
                  </div>
                )}
              </div>

              <label className="uv-file-upload-label">
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                <span>
                  {productImageFile
                    ? 'Cambiar imagen subida'
                    : 'Subir imagen (PNG, JPG, WebP)'}
                </span>
                <input
                  className="uv-file-upload-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(event) => {
                    setProductImageFile(event.target.files?.[0] ?? null)
                    setPreviewFailed(false)
                  }}
                />
              </label>

              {productImageFile && (
                <div className="uv-file-selected-chip">
                  <span>{productImageFile.name}</span>
                  <button
                    type="button"
                    onClick={() => setProductImageFile(null)}
                  >
                    Quitar
                  </button>
                </div>
              )}

              <label className="uv-crud-field">
                <span>O pegar URL de imagen (opcional)</span>
                <input
                  type="url"
                  placeholder="https://..."
                  disabled={Boolean(productImageFile)}
                  value={productImage}
                  onChange={(event) => {
                    setProductImage(event.target.value)
                    setPreviewFailed(false)
                  }}
                />
              </label>
            </section>

            {/* Live Catalog Summary Card & Submit */}
            <section className="uv-crud-card">
              <div className="uv-crud-card-header">
                <div className="uv-section-title-group">
                  <h2>Vista previa</h2>
                  <p>Resumen de tu publicación</p>
                </div>
              </div>

              <div className="uv-live-catalog-preview">
                <div className="uv-live-preview-top">
                  <span className="uv-live-preview-cat">
                    {activeCategoryConfig.name}
                  </span>
                  <span className="uv-mp-stock-pill">
                    {productStock !== '' && !Number.isNaN(numericStock)
                      ? `${Math.max(0, numericStock)} uds.`
                      : 'Stock pendiente'}
                  </span>
                </div>
                <p className="uv-live-preview-name">
                  {productName.trim() || 'Nombre del producto'}
                </p>
                <span className="uv-live-preview-price">
                  {productPrice && numericPrice > 0
                    ? copFormatter.format(numericPrice)
                    : '$ 0'}
                </span>
                {selectedOptions.length > 0 && (
                  <div className="uv-live-preview-chips">
                    {selectedOptions.slice(0, 5).map((opt) => (
                      <span key={opt} className="uv-live-preview-chip">
                        {opt}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <button
                className="uv-crud-btn primary full"
                type="submit"
                disabled={saving}
              >
                {saving ? 'Publicando…' : 'Publicar producto en catálogo'}
              </button>
            </section>
          </aside>
        </form>
      </main>
    </div>
  )
}

export default AdminCatalogPanel
