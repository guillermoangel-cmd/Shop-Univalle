import { useEffect, useState, type FormEvent } from 'react'
import {
  fetchCustomerOrders,
  processOrderPayment,
  updateCustomerOrderDetails,
  updateCustomerOrderStatus,
} from '../../api/ordersApi'
import {
  addCustomerAddress,
  deleteCustomerAddress,
  getCurrentUser,
  getMyProfile,
  selectCustomerAddress,
  updateMyProfile,
  type CurrentUser,
  type StoreProfile,
} from '../../api/usersApi'
import type {
  OrderReceipt,
  OrderStatus,
  PaymentMethod,
} from '../../types/cart'
import {
  UNIVALLE_SHIPPING_ZONES,
  calculateShippingByDistance,
  calculateShippingForAddress,
  formatAddressDetailsWithDistance,
} from '../../utils/shippingCalculator'
import '../catalogo/CatalogPage.css'

const copFormatter = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
})

function formatPrice(value: number): string {
  return copFormatter.format(value).replace(/\s+/g, '')
}

const ORDER_TRACKING_STEPS: { status: OrderStatus; label: string }[] = [
  { status: 'PAID', label: 'Pagado' },
  { status: 'PREPARING', label: 'Preparando' },
  { status: 'SHIPPING', label: 'Enviando' },
  { status: 'OUT_FOR_DELIVERY', label: 'En reparto' },
  { status: 'DELIVERED', label: 'Entregado' },
]

function getOrderStatusMeta(status: OrderStatus): {
  label: string
  tone: string
  stepIndex: number
  editable: boolean
  nextStatus: OrderStatus | null
  nextLabel: string
} {
  switch (status) {
    case 'PENDING_PAYMENT':
      return {
        label: 'PENDIENTE DE PAGO',
        tone: 'pending',
        stepIndex: -1,
        editable: true,
        nextStatus: null,
        nextLabel: '',
      }
    case 'PAID':
      return {
        label: 'PAGADO',
        tone: 'paid',
        stepIndex: 0,
        editable: true,
        nextStatus: 'PREPARING',
        nextLabel: 'Simular: Preparando →',
      }
    case 'PREPARING':
      return {
        label: 'PREPARANDO',
        tone: 'preparing',
        stepIndex: 1,
        editable: true,
        nextStatus: 'SHIPPING',
        nextLabel: 'Simular: Enviando →',
      }
    case 'SHIPPING':
      return {
        label: 'ENVIANDO',
        tone: 'shipping',
        stepIndex: 2,
        editable: false,
        nextStatus: 'OUT_FOR_DELIVERY',
        nextLabel: 'Simular: En reparto →',
      }
    case 'OUT_FOR_DELIVERY':
      return {
        label: 'EN REPARTO',
        tone: 'delivery',
        stepIndex: 3,
        editable: false,
        nextStatus: 'DELIVERED',
        nextLabel: 'Confirmar Entrega ✓',
      }
    case 'DELIVERED':
      return {
        label: 'ENTREGADO',
        tone: 'delivered',
        stepIndex: 4,
        editable: false,
        nextStatus: null,
        nextLabel: '',
      }
    case 'CANCELLED':
    default:
      return {
        label: 'CANCELADO',
        tone: 'cancelled',
        stepIndex: -2,
        editable: false,
        nextStatus: null,
        nextLabel: '',
      }
  }
}

interface ProfilePageProps {
  accessToken: string
  userId?: string
  userName?: string
  userEmail?: string
  role?: string
  bagCount?: number
  initialTab?: ProfileSectionTab
  onBack: () => void
  onOpenProfile?: () => void
  onOpenHistory?: () => void
  onOpenMyProducts?: () => void
  onOpenCart?: () => void
  onOpenManage?: () => void
  onOpenModeration?: () => void
  onLogout: () => void
}

type ProfileSectionTab = 'account' | 'orders'

function ProfilePage({
  accessToken,
  userId = '',
  userName = 'Usuario',
  userEmail = '',
  role = 'ESTUDIANTE',
  bagCount = 0,
  initialTab = 'account',
  onBack,
  onOpenProfile,
  onOpenHistory,
  onOpenMyProducts,
  onOpenCart,
  onOpenManage,
  onOpenModeration,
  onLogout,
}: ProfilePageProps) {
  const [activeTab, setActiveTab] = useState<ProfileSectionTab>(initialTab)

  useEffect(() => {
    setActiveTab(initialTab)
  }, [initialTab])
  const [user, setUser] = useState<CurrentUser | null>(null)
  const [storeProfile, setStoreProfile] = useState<StoreProfile | null>(null)
  const [orders, setOrders] = useState<OrderReceipt[]>([])
  const [ordersLoading, setOrdersLoading] = useState(false)
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null)
  const [updatingStatusOrderId, setUpdatingStatusOrderId] = useState<string | null>(null)
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null)
  const [editAddressDraft, setEditAddressDraft] = useState('')
  const [editRemovedProductIds, setEditRemovedProductIds] = useState<string[]>([])
  const [savingOrderEdit, setSavingOrderEdit] = useState(false)

  const [nickname, setNickname] = useState('')
  const [storeAddress, setStoreAddress] = useState('')
  const [shippingCost, setShippingCost] = useState('0')

  // Delivery address creation with distance calculation
  const [label, setLabel] = useState('')
  const [address, setAddress] = useState('')
  const [details, setDetails] = useState('')
  const [selectedZoneId, setSelectedZoneId] = useState('zona-sur')
  const [distanceKm, setDistanceKm] = useState(3.5)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const isAdmin = role === 'ADMINISTRATIVO' || role === 'ADMINISTRADOR'
  const roleLabel = isAdmin
    ? 'Administrador'
    : role === 'DOCENTE'
      ? 'Docente'
      : 'Estudiante'

  const liveAddressShipping = calculateShippingByDistance(
    distanceKm,
    selectedZoneId,
  )

  useEffect(() => {
    let active = true
    Promise.all([getCurrentUser(accessToken), getMyProfile(accessToken)])
      .then(([currentUserData, myProfileData]) => {
        if (!active) return
        setUser(currentUserData)
        setStoreProfile(myProfileData)
        setNickname(myProfileData.nickname)
        setStoreAddress(myProfileData.address || '')
        setShippingCost(String(myProfileData.shippingCost))
        setError('')

        const effectiveUserId = currentUserData.id || userId
        if (effectiveUserId) {
          setOrdersLoading(true)
          void fetchCustomerOrders(effectiveUserId, accessToken)
            .then((orderList) => {
              if (active) setOrders(Array.isArray(orderList) ? orderList : [])
            })
            .catch(() => {
              if (active) setOrders([])
            })
            .finally(() => {
              if (active) setOrdersLoading(false)
            })
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : 'No se pudo cargar tu perfil.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [accessToken, userId])

  async function payPendingOrder(
    order: OrderReceipt,
    method: PaymentMethod,
  ) {
    if (!order.id) {
      setError('No se pudo identificar el pedido para pagar.')
      return
    }

    setPayingOrderId(order.id)
    setError('')
    setMessage('')
    try {
      const result = await processOrderPayment(
        order.id,
        method,
        accessToken,
      )
      setOrders((currentOrders) =>
        currentOrders.map((currentOrder) =>
          currentOrder.id === order.id
            ? { ...currentOrder, status: result.orderStatus }
            : currentOrder,
        ),
      )
      setMessage(
        result.payment.status === 'APPROVED'
          ? `Pago sandbox aprobado para el pedido ${order.orderNumber}.`
          : `El pedido ${order.orderNumber} todavía está pendiente de pago.`,
      )
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'No se pudo procesar el pago del pedido.',
      )
    } finally {
      setPayingOrderId(null)
    }
  }

  async function saveStore(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const updatedStore = await updateMyProfile(accessToken, {
        nickname: nickname.trim(),
        address: storeAddress.trim(),
        shippingCost: Number(shippingCost),
      })
      setStoreProfile(updatedStore)
      setMessage('Configuración de tu tienda actualizada correctamente.')
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'No se pudo actualizar tu tienda.',
      )
    } finally {
      setSaving(false)
    }
  }

  async function createAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const formattedDetails = formatAddressDetailsWithDistance(
        details.trim(),
        selectedZoneId,
        distanceKm,
      )
      const result = await addCustomerAddress(accessToken, {
        label: label.trim(),
        address: address.trim(),
        details: formattedDetails,
      })
      setUser((current) =>
        current
          ? {
              ...current,
              addresses: result.addresses,
              selectedAddressId: result.selectedAddressId,
            }
          : current,
      )
      setLabel('')
      setAddress('')
      setDetails('')
      setMessage(
        `Dirección agregada con tarifa por distancia (${liveAddressShipping.distanceKm} km → ${formatPrice(liveAddressShipping.shippingCost)}).`,
      )
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'No se pudo guardar la dirección.',
      )
    } finally {
      setSaving(false)
    }
  }

  async function selectAddress(addressId: string) {
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const result = await selectCustomerAddress(accessToken, addressId)
      setUser((current) =>
        current
          ? {
              ...current,
              addresses: result.addresses,
              selectedAddressId: result.selectedAddressId,
            }
          : current,
      )
      setMessage('Dirección predeterminada seleccionada para tus pedidos.')
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'No se pudo seleccionar la dirección.',
      )
    } finally {
      setSaving(false)
    }
  }

  async function deleteAddress(addressId: string) {
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const result = await deleteCustomerAddress(accessToken, addressId)
      setUser((current) =>
        current
          ? {
              ...current,
              addresses: result.addresses,
              selectedAddressId: result.selectedAddressId,
            }
          : current,
      )
      setMessage('Dirección eliminada de tu perfil.')
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'No se pudo eliminar la dirección.',
      )
    } finally {
      setSaving(false)
    }
  }

  async function handleCancelOrder(orderId: string) {
    setCancellingOrderId(orderId)
    setError('')
    setMessage('')
    try {
      const updated = await updateCustomerOrderStatus(
        orderId,
        'CANCELLED',
        accessToken,
      )
      setOrders((prev) =>
        prev.map((order) => (order.id === orderId ? updated : order)),
      )
      if (editingOrderId === orderId) {
        setEditingOrderId(null)
      }
      setMessage(
        `Pedido #${updated.orderNumber} cancelado y existencias restauradas al inventario del catálogo.`,
      )
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'No se pudo cancelar el pedido.',
      )
    } finally {
      setCancellingOrderId(null)
    }
  }

  async function handleAdvanceOrderStatus(
    order: OrderReceipt,
    nextStatus: OrderStatus,
  ) {
    if (!order.id) return
    setUpdatingStatusOrderId(order.id)
    setError('')
    setMessage('')
    try {
      const updated = await updateCustomerOrderStatus(
        order.id,
        nextStatus,
        accessToken,
      )
      setOrders((prev) =>
        prev.map((item) => (item.id === order.id ? updated : item)),
      )
      if (editingOrderId === order.id && !getOrderStatusMeta(nextStatus).editable) {
        setEditingOrderId(null)
      }
      setMessage(
        `Pedido #${updated.orderNumber} actualizado al estado: ${getOrderStatusMeta(updated.status).label}.`,
      )
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'No se pudo actualizar el estado del pedido.',
      )
    } finally {
      setUpdatingStatusOrderId(null)
    }
  }

  function startEditingOrder(order: OrderReceipt) {
    if (!order.id) return
    setEditingOrderId(order.id)
    setEditAddressDraft(order.deliveryAddress)
    setEditRemovedProductIds([])
    setError('')
    setMessage('')
  }

  function toggleRemoveOrderItem(productId: string, totalDistinct: number) {
    setEditRemovedProductIds((current) => {
      if (current.includes(productId)) {
        return current.filter((id) => id !== productId)
      }
      if (current.length + 1 >= totalDistinct) {
        return current
      }
      return [...current, productId]
    })
  }

  async function handleSaveOrderEdit(order: OrderReceipt) {
    if (!order.id) return
    const trimmedAddress = editAddressDraft.trim()
    if (!trimmedAddress) {
      setError('Ingresa una dirección de entrega válida antes de guardar.')
      return
    }
    setSavingOrderEdit(true)
    setError('')
    setMessage('')
    try {
      const updated = await updateCustomerOrderDetails(
        order.id,
        {
          deliveryAddress: trimmedAddress,
          removeProductIds: editRemovedProductIds,
        },
        accessToken,
      )
      setOrders((prev) =>
        prev.map((item) => (item.id === order.id ? updated : item)),
      )
      setEditingOrderId(null)
      setEditRemovedProductIds([])
      setMessage(
        editRemovedProductIds.length > 0
          ? `Pedido #${updated.orderNumber} actualizado. Los productos retirados regresaron al inventario.`
          : `Dirección de entrega del pedido #${updated.orderNumber} actualizada correctamente.`,
      )
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'No se pudo guardar la edición del pedido.',
      )
    } finally {
      setSavingOrderEdit(false)
    }
  }

  const displayName = user?.name || userName
  const displayEmail = user?.email || userEmail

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
          <button
            type="button"
            className={`uv-header-tab ${activeTab === 'account' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('account')
              onOpenProfile?.()
            }}
          >
            MI PERFIL
          </button>
          <button
            type="button"
            className={`uv-header-tab ${activeTab === 'orders' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('orders')
              onOpenHistory?.()
            }}
          >
            HISTORIAL ({orders.length})
          </button>
          {onOpenMyProducts && (
            <button
              type="button"
              className="uv-header-tab"
              onClick={onOpenMyProducts}
            >
              MIS PRODUCTOS
            </button>
          )}
          {onOpenManage && (
            <button
              type="button"
              className="uv-header-tab"
              onClick={onOpenManage}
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
            {roleLabel} · {displayName}
          </span>

          <button
            type="button"
            className="uv-header-icon-btn active"
            aria-label="Mi perfil"
            title="Estás en tu perfil"
            onClick={() => setActiveTab('account')}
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

          <button type="button" className="uv-header-link" onClick={onLogout}>
            CERRAR SESIÓN
          </button>
        </div>
      </header>

      <main className="uv-catalog-main">
        {/* Profile Hero */}
        <div className="uv-subpage-hero">
          <div className="uv-profile-identity">
            <div className="uv-profile-avatar">
              {displayName.slice(0, 1).toUpperCase()}
            </div>
            <div>
              <p className="uv-subpage-eyebrow">
                Cuenta institucional · {roleLabel}
              </p>
              <h1 className="uv-subpage-title">{displayName}</h1>
              <p className="uv-subpage-desc">
                {displayEmail || 'Comunidad Universidad del Valle'} · Gestiona
                tu tienda y tus direcciones de entrega.
              </p>
            </div>
          </div>

          <div className="uv-subpage-hero-actions">
            {storeProfile && (
              <span className="uv-meta-pill">
                <span
                  className={`uv-meta-pill-dot ${storeProfile.active ? '' : 'inactive'}`}
                />
                {storeProfile.active ? 'Tienda activa' : 'Tienda inactiva'}
              </span>
            )}
            {user && (
              <span className="uv-meta-pill">
                {user.addresses.length}{' '}
                {user.addresses.length === 1 ? 'dirección' : 'direcciones'}
              </span>
            )}
            <span className="uv-meta-pill">
              {orders.length} {orders.length === 1 ? 'pedido' : 'pedidos'}
            </span>
          </div>
        </div>

        {loading && (
          <div className="uv-empty-catalog">
            <strong>Cargando información de tu perfil...</strong>
          </div>
        )}

        {error && (
          <div className="uv-crud-feedback error" role="alert">
            <span>{error}</span>
          </div>
        )}

        {message && (
          <div className="uv-crud-feedback" role="status">
            <span>{message}</span>
            <button
              type="button"
              className="uv-crud-feedback-close"
              onClick={() => setMessage('')}
            >
              ✕
            </button>
          </div>
        )}

        {/* TAB 1: STORE PROFILE & DELIVERY ADDRESSES WITH DISTANCE CALCULATOR */}
        {activeTab === 'account' && user && storeProfile && (
          <div className="uv-profile-workspace">
            {/* Left Column: Seller / Store Profile Configuration */}
            <aside className="uv-profile-sidebar-sticky">
              <section
                className="uv-crud-card"
                aria-labelledby="store-profile-title"
              >
                <div className="uv-crud-card-header">
                  <div className="uv-section-title-group">
                    <h2 id="store-profile-title">Perfil de vendedor</h2>
                    <p>Cómo te ven los compradores en el catálogo</p>
                  </div>
                  <span
                    className={`uv-status-badge ${storeProfile.active ? 'active' : 'inactive'}`}
                  >
                    {storeProfile.active ? 'Activa' : 'Inactiva'}
                  </span>
                </div>

                {/* Live Seller Identity Preview */}
                <div className="uv-seller-preview-card">
                  <div className="uv-seller-preview-avatar">
                    {(nickname || displayName).slice(0, 1).toUpperCase()}
                  </div>
                  <div className="uv-seller-preview-meta">
                    <span className="uv-seller-preview-kicker">
                      Vista previa en catálogo
                    </span>
                    <strong>{nickname.trim() || displayName}</strong>
                    <span>
                      {storeAddress.trim() || 'Campus Universidad del Valle'} ·
                      Despacho base:{' '}
                      {formatPrice(Math.max(0, Number(shippingCost) || 0))}
                    </span>
                  </div>
                </div>

                <form className="uv-profile-form-stack" onSubmit={saveStore}>
                  <label className="uv-crud-field">
                    <span>Apodo o nombre público de tu tienda</span>
                    <input
                      required
                      minLength={2}
                      maxLength={80}
                      placeholder="Ej. Librería Ingeniería UV / Tienda de Juan"
                      value={nickname}
                      onChange={(event) => setNickname(event.target.value)}
                    />
                  </label>

                  <label className="uv-crud-field">
                    <span>Ubicación o sede de despacho</span>
                    <input
                      maxLength={180}
                      placeholder="Ej. Campus Meléndez · Edificio E20"
                      value={storeAddress}
                      onChange={(event) => setStoreAddress(event.target.value)}
                    />
                  </label>

                  <label className="uv-crud-field">
                    <span>Tarifa base de despacho (COP)</span>
                    <input
                      required
                      type="number"
                      min="0"
                      step="1"
                      value={shippingCost}
                      onChange={(event) => setShippingCost(event.target.value)}
                    />
                  </label>

                  <div className="uv-card-footer-end">
                    <button
                      className="uv-crud-btn primary full"
                      type="submit"
                      disabled={saving}
                    >
                      {saving ? 'Guardando…' : 'Guardar perfil de tienda'}
                    </button>
                  </div>
                </form>
              </section>
            </aside>

            {/* Right Column: Saved Addresses + New Address & Distance Calculator */}
            <div className="uv-profile-main-stack">
              {/* Card 1: Saved Addresses */}
              <section
                className="uv-crud-card"
                aria-labelledby="addresses-title"
              >
                <div className="uv-crud-card-header">
                  <div className="uv-section-title-group">
                    <h2 id="addresses-title">Mis direcciones guardadas</h2>
                    <p>
                      Elige tu dirección predeterminada para calcular el costo de
                      envío en tus compras
                    </p>
                  </div>
                  <span className="uv-meta-pill">
                    {user.addresses.length} registradas
                  </span>
                </div>

                <div className="uv-address-list">
                  {user.addresses.length === 0 ? (
                    <p className="uv-crud-empty">
                      Aún no tienes direcciones registradas. Agrega tu primera
                      dirección abajo para calcular el envío por distancia y
                      agilizar tus pedidos.
                    </p>
                  ) : (
                    user.addresses.map((item) => {
                      const selected = user.selectedAddressId === item.id
                      const addrShipping = calculateShippingForAddress(item)
                      return (
                        <article
                          className={`uv-address-card ${selected ? 'selected' : ''}`}
                          key={item.id}
                        >
                          <div className="uv-address-card-info">
                            <div className="uv-address-card-top">
                              <strong>{item.label}</strong>
                              {selected && (
                                <span className="uv-status-badge active">
                                  Predeterminada
                                </span>
                              )}
                              <span className="uv-address-shipping-pill">
                                {addrShipping.distanceKm} km · Envío{' '}
                                {formatPrice(addrShipping.shippingCost)}
                              </span>
                            </div>
                            <p>{item.address}</p>
                            {item.details && <span>{item.details}</span>}
                          </div>

                          <div className="uv-crud-row-actions">
                            {!selected && (
                              <button
                                className="uv-crud-btn secondary"
                                type="button"
                                disabled={saving}
                                onClick={() => void selectAddress(item.id)}
                              >
                                Elegir
                              </button>
                            )}
                            <button
                              className="uv-crud-btn danger"
                              type="button"
                              disabled={saving}
                              onClick={() => void deleteAddress(item.id)}
                            >
                              Eliminar
                            </button>
                          </div>
                        </article>
                      )
                    })
                  )}
                </div>
              </section>

              {/* Card 2: Add New Address & Distance Calculator */}
              <section
                className="uv-crud-card"
                aria-labelledby="new-address-title"
              >
                <div className="uv-crud-card-header">
                  <div className="uv-section-title-group">
                    <h2 id="new-address-title">Agregar nueva dirección</h2>
                    <p>
                      La tarifa de envío se calcula automáticamente según la
                      distancia desde el campus
                    </p>
                  </div>
                </div>

                <form className="uv-profile-form-stack" onSubmit={createAddress}>
                  <div className="uv-crud-grid-2">
                    <label className="uv-crud-field">
                      <span>Etiqueta</span>
                      <input
                        required
                        maxLength={40}
                        placeholder="Ej. Casa, Campus Meléndez, Apto"
                        value={label}
                        onChange={(event) => setLabel(event.target.value)}
                      />
                    </label>
                    <label className="uv-crud-field">
                      <span>Dirección de entrega</span>
                      <input
                        required
                        maxLength={180}
                        placeholder="Ej. Calle 13 # 100-00 / Cra 80 # 16-20"
                        value={address}
                        onChange={(event) => setAddress(event.target.value)}
                      />
                    </label>
                  </div>

                  {/* Distance & Zone Selector from Univalle */}
                  <div className="uv-distance-calc-box">
                    <div className="uv-crud-grid-2">
                      <label className="uv-crud-field">
                        <span>Zona respecto a Univalle</span>
                        <select
                          value={selectedZoneId}
                          onChange={(e) => {
                            const nextZoneId = e.target.value
                            setSelectedZoneId(nextZoneId)
                            const z = UNIVALLE_SHIPPING_ZONES.find(
                              (item) => item.id === nextZoneId,
                            )
                            if (z) setDistanceKm(z.defaultDistanceKm)
                          }}
                        >
                          {UNIVALLE_SHIPPING_ZONES.map((z) => (
                            <option key={z.id} value={z.id}>
                              {z.name} (~{z.defaultDistanceKm} km)
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="uv-crud-field">
                        <span>Distancia estimada (km)</span>
                        <input
                          type="number"
                          min="0.5"
                          max="45"
                          step="0.5"
                          value={distanceKm}
                          onChange={(e) =>
                            setDistanceKm(Math.max(0.5, Number(e.target.value)))
                          }
                        />
                      </label>
                    </div>

                    <div className="uv-distance-calc-result">
                      <span>
                        Tarifa calculada para{' '}
                        <strong>{liveAddressShipping.distanceKm} km</strong>{' '}
                        desde el campus
                      </span>
                      <strong>
                        Envío estimado:{' '}
                        {formatPrice(liveAddressShipping.shippingCost)}
                      </strong>
                    </div>
                  </div>

                  <label className="uv-crud-field">
                    <span>Punto de referencia o portería (opcional)</span>
                    <input
                      maxLength={140}
                      placeholder="Edificio E20, oficina 204, conjunto residencial..."
                      value={details}
                      onChange={(event) => setDetails(event.target.value)}
                    />
                  </label>

                  <div className="uv-card-footer-end">
                    <button
                      className="uv-crud-btn secondary"
                      type="submit"
                      disabled={saving}
                    >
                      + Guardar dirección
                    </button>
                  </div>
                </form>
              </section>
            </div>
          </div>
        )}

        {/* TAB 2: ORDER HISTORY (HISTORIAL DE PEDIDOS) */}
        {activeTab === 'orders' && (
          <section
            className="uv-crud-section"
            aria-labelledby="order-history-heading"
          >
            <div className="uv-crud-section-header">
              <div>
                <h2 id="order-history-heading">
                  Historial de Mis Pedidos ({orders.length})
                </h2>
                <span>
                  Registro histórico de compras procesadas en el microservicio
                  de órdenes (orders-service)
                </span>
              </div>
              {onOpenCart && (
                <button
                  type="button"
                  className="uv-crud-btn secondary"
                  onClick={onOpenCart}
                >
                  Ir a Mi Carrito Actual →
                </button>
              )}
            </div>

            {ordersLoading ? (
              <div className="uv-empty-catalog">
                <strong>Consultando historial de pedidos...</strong>
              </div>
            ) : orders.length === 0 ? (
              <div className="uv-empty-catalog">
                <strong>Aún no has realizado pedidos</strong>
                <p>
                  Cuando agregues productos al carrito y completes un pedido,
                  aparecerá aquí con todo su desglose de productos, envío por
                  distancia e impuestos.
                </p>
              </div>
            ) : (
              <div className="uv-orders-history-list">
                {orders.map((order) => {
                  const formattedDate = order.createdAt
                    ? new Date(order.createdAt).toLocaleString('es-CO', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })
                    : 'Reciente'

                  const statusMeta = getOrderStatusMeta(order.status)
                  const isEditingThisOrder =
                    Boolean(order.id) && editingOrderId === order.id
                  const isOrderBusy =
                    cancellingOrderId === order.id ||
                    payingOrderId === order.id ||
                    updatingStatusOrderId === order.id ||
                    (savingOrderEdit && isEditingThisOrder)

                  return (
                    <article
                      className="uv-order-history-card"
                      key={order.id ?? order.orderNumber}
                    >
                      <div className="uv-order-history-header">
                        <div>
                          <span className="uv-order-number-badge">
                            ORDEN #{order.orderNumber}
                          </span>
                          <span className="uv-order-date">
                            Realizado el {formattedDate}
                          </span>
                        </div>
                        <div className="uv-order-header-right">
                          <span
                            className={`uv-order-status-pill tone-${statusMeta.tone}`}
                          >
                            {statusMeta.label}
                          </span>
                          <strong className="uv-order-total-highlight">
                            {formatPrice(order.totalFinal)}
                          </strong>
                        </div>
                      </div>

                      {/* Order Tracking Progress Stepper */}
                      {order.status === 'CANCELLED' ? (
                        <div className="uv-order-cancelled-banner">
                          <span>
                            ✕ Este pedido fue cancelado y sus unidades fueron
                            devueltas al inventario del catálogo.
                          </span>
                        </div>
                      ) : (
                        <div
                          className="uv-order-stepper"
                          aria-label={`Seguimiento del pedido ${order.orderNumber}`}
                        >
                          {ORDER_TRACKING_STEPS.map((step, index) => {
                            const isCompleted = statusMeta.stepIndex > index
                            const isCurrent = statusMeta.stepIndex === index
                            return (
                              <div
                                key={step.status}
                                className={`uv-order-step ${isCompleted ? 'completed' : ''} ${isCurrent ? 'current' : ''}`}
                              >
                                <div className="uv-order-step-head">
                                  <span className="uv-order-step-dot">
                                    {isCompleted ? '✓' : index + 1}
                                  </span>
                                  {index < ORDER_TRACKING_STEPS.length - 1 && (
                                    <span
                                      className={`uv-order-step-line ${isCompleted ? 'completed' : ''}`}
                                    />
                                  )}
                                </div>
                                <span className="uv-order-step-label">
                                  {step.label}
                                </span>
                              </div>
                            )
                          })}
                        </div>
                      )}

                      {/* Order Action Toolbar (Edit/Cancel before SHIPPING + Status Demo Advancement) */}
                      <div className="uv-order-actions-toolbar">
                        <div className="uv-order-actions-left">
                          {statusMeta.editable && order.id ? (
                            <>
                              <button
                                type="button"
                                className="uv-crud-btn secondary"
                                disabled={isOrderBusy}
                                onClick={() =>
                                  isEditingThisOrder
                                    ? setEditingOrderId(null)
                                    : startEditingOrder(order)
                                }
                              >
                                {isEditingThisOrder
                                  ? 'Cerrar edición'
                                  : 'Editar pedido'}
                              </button>
                              <button
                                type="button"
                                className="uv-crud-btn danger"
                                disabled={isOrderBusy}
                                onClick={() =>
                                  void handleCancelOrder(order.id!)
                                }
                              >
                                {cancellingOrderId === order.id
                                  ? 'Cancelando...'
                                  : 'Cancelar pedido'}
                              </button>
                            </>
                          ) : order.status !== 'CANCELLED' ? (
                            <span className="uv-order-lock-note">
                              {order.status === 'DELIVERED'
                                ? '✓ Pedido entregado satisfactoriamente'
                                : 'En ruta de envío · ya no se puede editar ni cancelar'}
                            </span>
                          ) : null}
                        </div>

                        {statusMeta.nextStatus && order.id && (
                          <button
                            type="button"
                            className="uv-order-advance-btn"
                            disabled={isOrderBusy}
                            onClick={() =>
                              void handleAdvanceOrderStatus(
                                order,
                                statusMeta.nextStatus!,
                              )
                            }
                          >
                            {updatingStatusOrderId === order.id
                              ? 'Actualizando...'
                              : statusMeta.nextLabel}
                          </button>
                        )}
                      </div>

                      {order.status === 'PENDING_PAYMENT' && order.id && (
                        <div className="uv-order-payment-actions">
                          <button
                            type="button"
                            className="uv-crud-btn primary"
                            disabled={isOrderBusy}
                            onClick={() =>
                              void payPendingOrder(order, 'PSE')
                            }
                          >
                            {payingOrderId === order.id
                              ? 'Procesando pago…'
                              : 'Pagar ahora con PSE'}
                          </button>
                          <button
                            type="button"
                            className="uv-crud-btn secondary"
                            disabled={isOrderBusy}
                            onClick={() =>
                              void payPendingOrder(order, 'CARD')
                            }
                          >
                            Pagar con tarjeta
                          </button>
                          <span>
                            Pago sandbox: no se realizan cobros reales.
                          </span>
                        </div>
                      )}

                      {/* Inline Edit Panel (only before SHIPPING) */}
                      {isEditingThisOrder && statusMeta.editable && (
                        <div className="uv-order-edit-panel">
                          <div className="uv-order-edit-header">
                            <strong>Modificar pedido antes del envío</strong>
                            <span>
                              Cambia la dirección de entrega o retira productos
                              que ya no desees.
                            </span>
                          </div>

                          {user && user.addresses.length > 0 && (
                            <label className="uv-crud-field">
                              <span>Usar una de tus direcciones guardadas</span>
                              <select
                                value=""
                                onChange={(event) => {
                                  const picked = user.addresses.find(
                                    (addr) => addr.id === event.target.value,
                                  )
                                  if (!picked) return
                                  const calc = calculateShippingForAddress(picked)
                                  setEditAddressDraft(
                                    `${picked.label} · ${picked.address} · ${calc.distanceKm} km desde Univalle`,
                                  )
                                }}
                              >
                                <option value="">
                                  -- Seleccionar dirección guardada --
                                </option>
                                {user.addresses.map((addr) => (
                                  <option key={addr.id} value={addr.id}>
                                    {addr.label} — {addr.address}
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}

                          <label className="uv-crud-field">
                            <span>Dirección de entrega corregida</span>
                            <input
                              type="text"
                              maxLength={300}
                              value={editAddressDraft}
                              onChange={(event) =>
                                setEditAddressDraft(event.target.value)
                              }
                              placeholder="Ej. Bloque E · Campus Meléndez"
                            />
                          </label>

                          <div className="uv-order-edit-items">
                            <span className="uv-order-edit-items-label">
                              Productos del pedido ({order.items.length})
                            </span>
                            {order.items.length <= 1 ? (
                              <p className="uv-order-edit-hint">
                                Este pedido solo tiene un producto. Si ya no lo
                                deseas, usa el botón{' '}
                                <strong>Cancelar pedido</strong> para devolverlo
                                al inventario.
                              </p>
                            ) : (
                              <>
                                <div className="uv-order-edit-items-list">
                                  {order.items.map((item) => {
                                    const marked =
                                      editRemovedProductIds.includes(
                                        item.productId,
                                      )
                                    const isLastRemaining =
                                      !marked &&
                                      order.items.length -
                                        editRemovedProductIds.length <=
                                        1
                                    return (
                                      <div
                                        key={item.productId}
                                        className={`uv-order-edit-item-row ${marked ? 'removed' : ''}`}
                                      >
                                        <div>
                                          <strong>{item.name}</strong>
                                          <span>
                                            {item.quantity} x{' '}
                                            {formatPrice(item.price)}
                                          </span>
                                        </div>
                                        <button
                                          type="button"
                                          className={`uv-crud-btn ${marked ? 'secondary' : 'danger'}`}
                                          disabled={isLastRemaining}
                                          title={
                                            isLastRemaining
                                              ? 'El pedido debe conservar al menos un producto'
                                              : undefined
                                          }
                                          onClick={() =>
                                            toggleRemoveOrderItem(
                                              item.productId,
                                              order.items.length,
                                            )
                                          }
                                        >
                                          {marked ? 'Conservar' : 'Quitar'}
                                        </button>
                                      </div>
                                    )
                                  })}
                                </div>
                                <p className="uv-order-edit-hint">
                                  Al guardar, el total se recalcula
                                  automáticamente y los productos quitados
                                  regresan al stock.
                                </p>
                              </>
                            )}
                          </div>

                          <div className="uv-order-edit-footer">
                            <button
                              type="button"
                              className="uv-crud-btn secondary"
                              disabled={savingOrderEdit}
                              onClick={() => setEditingOrderId(null)}
                            >
                              Descartar
                            </button>
                            <button
                              type="button"
                              className="uv-crud-btn primary"
                              disabled={savingOrderEdit}
                              onClick={() => void handleSaveOrderEdit(order)}
                            >
                              {savingOrderEdit
                                ? 'Guardando cambios...'
                                : 'Guardar cambios del pedido'}
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="uv-order-delivery-bar">
                        <span>
                          <strong>Dirección de entrega:</strong>{' '}
                          {order.deliveryAddress}
                        </span>
                        {order.promoCode && (
                          <span className="uv-role-pill admin">
                            Cupón aplicado: {order.promoCode}
                          </span>
                        )}
                      </div>

                      <div className="uv-order-items-table">
                        {order.items.map((item, idx) => (
                          <div
                            className="uv-order-history-item"
                            key={`${item.productId}-${idx}`}
                          >
                            <div className="uv-order-history-item-main">
                              <strong>{item.name}</strong>
                              <span>
                                {item.category}
                                {item.description
                                  ? ` · ${item.description}`
                                  : ''}
                              </span>
                            </div>
                            <div className="uv-order-history-item-numbers">
                              <span>
                                {item.quantity} x {formatPrice(item.price)}
                              </span>
                              <strong>
                                {formatPrice(
                                  item.lineTotal ?? item.price * item.quantity,
                                )}
                              </strong>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="uv-order-financial-footer">
                        <span>
                          Subtotal: <strong>{formatPrice(order.subtotal)}</strong>
                        </span>
                        {order.discountAmount > 0 && (
                          <span className="uv-discount-text">
                            Descuento:{' '}
                            <strong>-{formatPrice(order.discountAmount)}</strong>
                          </span>
                        )}
                        <span>
                          Envío (por distancia):{' '}
                          <strong>{formatPrice(order.estimatedShipping)}</strong>
                        </span>
                        <span>
                          IVA (19%): <strong>+{formatPrice(order.taxes)}</strong>
                        </span>
                        <span className="uv-order-final-sum">
                          Total Final:{' '}
                          <strong>{formatPrice(order.totalFinal)}</strong>
                        </span>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  )
}

export default ProfilePage
