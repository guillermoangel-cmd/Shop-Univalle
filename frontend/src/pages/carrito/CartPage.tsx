import { useEffect, useState, type FormEvent } from 'react'
import {
  getCurrentUser,
  selectCustomerAddress,
  type CustomerAddress,
} from '../../api/usersApi'
import type {
  CartState,
  OrderReceipt,
  PaymentMethod,
  PaymentResult,
} from '../../types/cart'
import {
  calculateShippingByDistance,
  calculateShippingForAddress,
} from '../../utils/shippingCalculator'
import './CartPage.css'

const copFormatter = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
})

function formatPrice(value: number): string {
  return copFormatter.format(value).replace(/\s+/g, '')
}

function padTwoDigits(num: number): string {
  return String(num).padStart(2, '0')
}

interface CartPageProps {
  cart: CartState
  cartError: string
  isAuthenticated: boolean
  accessToken: string
  onBackToCatalog: () => void
  onOpenProfile: () => void
  onOpenHistory?: () => void
  onGoToLogin: () => void
  onLogout: () => void
  onUpdateQuantity: (productId: string, quantity: number) => void
  onToggleSelected: (productId: string, selected: boolean) => void
  onToggleFavorite: (productId: string, favorite: boolean) => void
  onRemoveItem: (productId: string) => void
  onClearAll: () => void
  onApplyPromo: (code: string, dynamicShipping?: number) => Promise<void>
  onSyncShippingCost?: (dynamicShipping: number) => Promise<void>
  onCheckout: (
    mode: 'AUTHENTICATED' | 'GUEST',
    deliveryAddress: string,
    paymentMethod: PaymentMethod,
    dynamicShipping?: number,
  ) => Promise<{
    order: OrderReceipt
    payment?: PaymentResult
    paymentError?: string
  } | null>
  onRetryPayment: (
    orderId: string,
    paymentMethod: PaymentMethod,
  ) => Promise<PaymentResult>
}

function CartPage({
  cart,
  cartError,
  isAuthenticated,
  accessToken,
  onBackToCatalog,
  onOpenProfile,
  onOpenHistory,
  onGoToLogin,
  onLogout,
  onUpdateQuantity,
  onToggleSelected,
  onToggleFavorite,
  onRemoveItem,
  onClearAll,
  onApplyPromo,
  onSyncShippingCost,
  onCheckout,
  onRetryPayment,
}: CartPageProps) {
  const [promoInput, setPromoInput] = useState(cart.summary.promoCode ?? '')
  const [promoMessage, setPromoMessage] = useState<{
    type: 'error' | 'success'
    text: string
  } | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [lastOrder, setLastOrder] = useState<OrderReceipt | null>(null)
  const [lastPayment, setLastPayment] = useState<PaymentResult | null>(null)
  const [paymentError, setPaymentError] = useState('')
  const [retryingPayment, setRetryingPayment] = useState(false)
  const [customerAddresses, setCustomerAddresses] = useState<CustomerAddress[]>(
    [],
  )
  const [selectedAddressId, setSelectedAddressId] = useState('')
  const [addressLoadError, setAddressLoadError] = useState('')
  const [customDistanceOverrideKm, setCustomDistanceOverrideKm] = useState<
    number | null
  >(null)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('PSE')
  // Campos visuales (solo diseño demo; nunca se envían datos reales de tarjeta al backend)
  const [cardHolder, setCardHolder] = useState('')
  const [cardNumber, setCardNumber] = useState('')
  const [cardExpiry, setCardExpiry] = useState('')
  const [cardCvv, setCardCvv] = useState('')
  const [pseBank, setPseBank] = useState('Bancolombia')
  const [psePersonType, setPsePersonType] = useState('Natural')
  const [pseDocument, setPseDocument] = useState('')
  const [pseEmail, setPseEmail] = useState('')
  const [cashPoint, setCashPoint] = useState('En mi dirección seleccionada')
  const [cashPayForm, setCashPayForm] = useState('Efectivo exacto')
  const [cashNote, setCashNote] = useState('')
  const [stockByProductId, setStockByProductId] = useState<
    Record<string, number>
  >({})

  const formatCardNumberInput = (raw: string) =>
    raw
      .replace(/\D/g, '')
      .slice(0, 16)
      .replace(/(\d{4})(?=\d)/g, '$1 ')

  const formatExpiryInput = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 4)
    if (digits.length <= 2) return digits
    return `${digits.slice(0, 2)}/${digits.slice(2)}`
  }

  useEffect(() => {
    let active = true
    void fetch('/api/products')
      .then(async (res) => {
        if (!res.ok) return []
        const data = (await res.json()) as unknown
        return Array.isArray(data)
          ? (data as { id?: string; stock?: number }[])
          : []
      })
      .then((list) => {
        if (!active) return
        const nextMap: Record<string, number> = {}
        for (const item of list) {
          if (typeof item.id === 'string' && typeof item.stock === 'number') {
            nextMap[item.id] = item.stock
          }
        }
        setStockByProductId(nextMap)
      })
      .catch(() => {
        // Keep empty stock map if catalog cannot be reached; backend gateway still enforces limits.
      })
    return () => {
      active = false
    }
  }, [cart.items.length])

  const selectedAddressObj =
    customerAddresses.find((item) => item.id === selectedAddressId) ?? null
  const baseAddressShipping = calculateShippingForAddress(selectedAddressObj)
  const effectiveDistanceCalc =
    customDistanceOverrideKm !== null
      ? calculateShippingByDistance(
          customDistanceOverrideKm,
          baseAddressShipping.zoneId,
        )
      : baseAddressShipping

  const dynamicShippingCost = effectiveDistanceCalc.shippingCost

  useEffect(() => {
    if (!isAuthenticated || !accessToken) return
    let active = true
    void getCurrentUser(accessToken)
      .then((user) => {
        if (!active) return
        setCustomerAddresses(user.addresses)
        const chosenId = user.selectedAddressId ?? user.addresses[0]?.id ?? ''
        setSelectedAddressId(chosenId)
        setCustomDistanceOverrideKm(null)
      })
      .catch((cause: unknown) => {
        if (active) {
          setCustomerAddresses([])
          setAddressLoadError(
            cause instanceof Error
              ? cause.message
              : 'No se pudieron cargar las direcciones.',
          )
        }
      })
    return () => {
      active = false
    }
  }, [accessToken, isAuthenticated])

  // Sync dynamic distance-based shipping cost with orders-service cart
  useEffect(() => {
    if (!isAuthenticated || !onSyncShippingCost) return
    if (
      cart.summary.totalItems > 0 &&
      cart.summary.estimatedShipping !== dynamicShippingCost
    ) {
      void onSyncShippingCost(dynamicShippingCost)
    }
  }, [
    isAuthenticated,
    dynamicShippingCost,
    cart.summary.totalItems,
    cart.summary.estimatedShipping,
    onSyncShippingCost,
  ])

  const applyCodeDirectly = async (codeToApply: string) => {
    setPromoInput(codeToApply)
    setPromoMessage(null)
    try {
      await onApplyPromo(codeToApply, dynamicShippingCost)
      if (codeToApply.trim()) {
        setPromoMessage({
          type: 'success',
          text: `Cupón ${codeToApply.trim().toUpperCase()} aplicado correctamente al pedido.`,
        })
      } else {
        setPromoMessage({
          type: 'success',
          text: 'Cupón retirado del pedido.',
        })
      }
    } catch (error) {
      setPromoMessage({
        type: 'error',
        text:
          error instanceof Error
            ? error.message
            : 'No fue posible aplicar el código.',
      })
    }
  }

  const handlePromoSubmit = async (event: FormEvent) => {
    event.preventDefault()
    await applyCodeDirectly(promoInput)
  }

  const handleProcessCheckout = async (mode: 'AUTHENTICATED' | 'GUEST') => {
    const address = customerAddresses.find(
      (item) => item.id === selectedAddressId,
    )
    if (!address) {
      setPromoMessage({
        type: 'error',
        text: 'Agrega y selecciona una dirección de entrega en tu perfil antes de pagar.',
      })
      return
    }
    setSubmitting(true)
    setPromoMessage(null)
    try {
      const deliveryAddress = [
        address.label,
        address.address,
        `${effectiveDistanceCalc.distanceKm} km desde Univalle`,
      ]
        .filter(Boolean)
        .join(' · ')
      const createdOrder = await onCheckout(
        mode,
        deliveryAddress,
        paymentMethod,
        dynamicShippingCost,
      )
      if (createdOrder) {
        setLastOrder(createdOrder.order)
        setLastPayment(createdOrder.payment ?? null)
        setPaymentError(createdOrder.paymentError ?? '')
        void fetch('/api/products')
          .then(async (res) => (res.ok ? ((await res.json()) as unknown) : []))
          .then((data) => {
            if (!Array.isArray(data)) return
            const nextMap: Record<string, number> = {}
            for (const entry of data as { id?: string; stock?: number }[]) {
              if (typeof entry.id === 'string' && typeof entry.stock === 'number') {
                nextMap[entry.id] = entry.stock
              }
            }
            setStockByProductId(nextMap)
          })
          .catch(() => {})
      }
    } catch (error) {
      setPromoMessage({
        type: 'error',
        text:
          error instanceof Error
            ? error.message
            : 'Error al procesar el pedido.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  const handleRetryPayment = async () => {
    if (!lastOrder?.id) return
    setRetryingPayment(true)
    setPaymentError('')
    try {
      const result = await onRetryPayment(lastOrder.id, paymentMethod)
      setLastOrder((order) =>
        order ? { ...order, status: result.orderStatus } : order,
      )
      setLastPayment(result)
    } catch (error) {
      setPaymentError(
        error instanceof Error
          ? error.message
          : 'No se pudo reintentar el pago.',
      )
    } finally {
      setRetryingPayment(false)
    }
  }

  const handleAddressSelection = async (addressId: string) => {
    setSelectedAddressId(addressId)
    setCustomDistanceOverrideKm(null)
    if (!addressId || !accessToken) return
    try {
      const result = await selectCustomerAddress(accessToken, addressId)
      setCustomerAddresses(result.addresses)
      setSelectedAddressId(result.selectedAddressId ?? '')
      setPromoMessage(null)
    } catch (error) {
      setPromoMessage({
        type: 'error',
        text:
          error instanceof Error
            ? error.message
            : 'No se pudo seleccionar la dirección.',
      })
    }
  }

  const { summary, items } = cart
  const displayedShipping =
    summary.totalItems > 0 ? dynamicShippingCost : 0
  const displayedTaxable = Math.max(0, summary.subtotal - summary.discountAmount)
  const displayedTaxes = Math.round(displayedTaxable * summary.taxRate)
  const displayedTotalFinal =
    summary.totalItems > 0
      ? displayedTaxable + displayedShipping + displayedTaxes
      : 0

  return (
    <div className="uv-cart-page">
      {/* Top Navbar */}
      <header className="uv-topbar">
        <button
          type="button"
          className="uv-brand"
          onClick={onBackToCatalog}
          aria-label="Volver a Tienda Univalle"
        >
          <img
            src="/assets/univalle-logo.png"
            alt="Logo Universidad del Valle"
            className="uv-brand-logo-img"
          />
          <span className="uv-brand-text">TIENDA UNIVALLE</span>
        </button>

        <div className="uv-nav-center">
          <button
            type="button"
            className="uv-catalog-tab"
            onClick={onBackToCatalog}
          >
            CATÁLOGO
          </button>
        </div>

        <div className="uv-nav-right">
          {isAuthenticated ? (
            <>
              <button
                type="button"
                className="uv-profile-icon-btn"
                onClick={onOpenProfile}
                aria-label="Mi perfil"
                title="Mi perfil, direcciones e historial de pedidos"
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
              <button type="button" className="uv-nav-link" onClick={onLogout}>
                CERRAR SESIÓN
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="uv-nav-link"
                onClick={onGoToLogin}
              >
                INICIAR SESIÓN
              </button>
              <button
                type="button"
                className="uv-nav-link"
                onClick={onGoToLogin}
              >
                REGISTRO
              </button>
            </>
          )}

          <button
            type="button"
            className="uv-bag-icon-btn"
            aria-label={`Carrito con ${summary.totalItems} artículos`}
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
            {items.length > 0 && <span className="uv-bag-dot" />}
          </button>
        </div>
      </header>

      <main className="uv-cart-container">
        {cartError && (
          <p className="profile-feedback error" role="alert">
            {cartError}
          </p>
        )}

        {/* Order Confirmation Modal after checkout */}
        {lastOrder && (
          <div
            className="uv-checkout-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="uv-checkout-modal-title"
            onClick={(event) => {
              if (event.target === event.currentTarget) setLastOrder(null)
            }}
          >
            <div className="uv-checkout-modal">
              <button
                type="button"
                className="uv-checkout-modal-close"
                onClick={() => setLastOrder(null)}
                aria-label="Cerrar confirmación de pedido"
              >
                ✕
              </button>

              <div
                className={`uv-checkout-modal-icon ${lastOrder.status === 'PAID' ? 'paid' : 'pending'}`}
                aria-hidden="true"
              >
                {lastOrder.status === 'PAID' ? (
                  <svg
                    width="30"
                    height="30"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                ) : (
                  <svg
                    width="30"
                    height="30"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <polyline points="12 6 12 12 16 14" />
                  </svg>
                )}
              </div>

              <span className="uv-checkout-modal-badge">
                ORDEN #{lastOrder.orderNumber}
              </span>
              <h3 id="uv-checkout-modal-title">
                {lastOrder.status === 'PAID'
                  ? '¡Compra confirmada exitosamente!'
                  : '¡Pedido registrado correctamente!'}
              </h3>
              <p className="uv-checkout-modal-subtitle">
                {lastOrder.status === 'PAID'
                  ? 'Tu pago sandbox fue aprobado y ya estamos listos para preparar tu pedido.'
                  : lastPayment?.payment.method === 'CAMPUS_CASH'
                    ? 'Tu pedido quedó reservado para pago contraentrega en el punto seleccionado.'
                    : 'Tu pedido quedó registrado con pago pendiente.'}
              </p>

              {/* Mini Order Status Preview */}
              <div className="uv-checkout-mini-steps" aria-label="Estado inicial del pedido">
                <div className="uv-mini-step active">
                  <span className="uv-mini-dot">✓</span>
                  <span>{lastOrder.status === 'PAID' ? 'Pagado' : 'Pendiente'}</span>
                </div>
                <span className="uv-mini-line" />
                <div className="uv-mini-step">
                  <span className="uv-mini-dot">2</span>
                  <span>Preparando</span>
                </div>
                <span className="uv-mini-line" />
                <div className="uv-mini-step">
                  <span className="uv-mini-dot">3</span>
                  <span>Enviando</span>
                </div>
                <span className="uv-mini-line" />
                <div className="uv-mini-step">
                  <span className="uv-mini-dot">4</span>
                  <span>Entregado</span>
                </div>
              </div>

              <div className="uv-checkout-summary-grid">
                <div>
                  <span>Total del pedido</span>
                  <strong>{formatPrice(lastOrder.totalFinal)}</strong>
                </div>
                <div>
                  <span>Método de pago</span>
                  <strong>
                    {lastPayment?.payment.method === 'CARD'
                      ? 'Tarjeta (Demo)'
                      : lastPayment?.payment.method === 'CAMPUS_CASH'
                        ? 'Contraentrega UV'
                        : lastPayment?.payment.method === 'PSE'
                          ? 'PSE Institucional'
                          : paymentMethod === 'CARD'
                            ? 'Tarjeta (Demo)'
                            : paymentMethod === 'CAMPUS_CASH'
                              ? 'Contraentrega UV'
                              : 'PSE Institucional'}
                  </strong>
                </div>
                <div>
                  <span>Artículos</span>
                  <strong>
                    {lastOrder.totalItems}{' '}
                    {lastOrder.totalItems === 1 ? 'unidad' : 'unidades'} · Envío{' '}
                    {formatPrice(lastOrder.estimatedShipping)}
                  </strong>
                </div>
                <div>
                  <span>Dirección de entrega</span>
                  <strong>{lastOrder.deliveryAddress}</strong>
                </div>
              </div>

              {paymentError && (
                <p className="uv-checkout-modal-error" role="alert">
                  {paymentError}
                </p>
              )}

              <p className="uv-checkout-modal-tip">
                ¿Te equivocaste de dirección o ya no quieres un producto? Puedes{' '}
                <strong>editar o cancelar tu pedido</strong> desde el Historial
                antes de que entre en estado <strong>Enviando</strong>.
              </p>

              <div className="uv-checkout-modal-actions">
                {lastOrder.status === 'PENDING_PAYMENT' &&
                  (!lastPayment || lastPayment.payment.status === 'DECLINED') && (
                    <button
                      type="button"
                      className="uv-btn-outline"
                      onClick={() => void handleRetryPayment()}
                      disabled={retryingPayment}
                    >
                      {retryingPayment ? 'Reintentando…' : 'Reintentar pago'}
                    </button>
                  )}
                <button
                  type="button"
                  className="uv-checkout-modal-secondary"
                  onClick={() => {
                    setLastOrder(null)
                    onBackToCatalog()
                  }}
                >
                  Seguir comprando
                </button>
                <button
                  type="button"
                  className="uv-checkout-modal-primary"
                  onClick={() => {
                    setLastOrder(null)
                    ;(onOpenHistory ?? onOpenProfile)()
                  }}
                >
                  Ver seguimiento en Historial →
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="uv-cart-grid">
          {/* Left Column: Cart Items */}
          <section aria-label="Productos en el carrito">
            <div className="uv-cart-header">
              <div className="uv-cart-title-group">
                <h1 className="uv-cart-title">CARRITO</h1>
                <span className="uv-cart-count">
                  {padTwoDigits(summary.distinctItemsCount)}
                </span>
              </div>

              {items.length > 0 && (
                <button
                  type="button"
                  className="uv-clear-all-btn"
                  onClick={onClearAll}
                >
                  ELIMINAR TODO
                </button>
              )}
            </div>

            {items.length === 0 ? (
              <div className="uv-empty-cart">
                <h3>Tu carrito está vacío</h3>
                <p>
                  Explora el catálogo institucional, elige tus tallas o productos
                  y agrégalos al carrito.
                </p>
                <div className="uv-empty-actions">
                  <button
                    type="button"
                    className="uv-checkout-primary-btn"
                    style={{
                      width: 'auto',
                      padding: '0 22px',
                      marginBottom: 0,
                    }}
                    onClick={onBackToCatalog}
                  >
                    EXPLORAR CATÁLOGO
                  </button>
                </div>
              </div>
            ) : (
              <div className="uv-cart-items-list">
                {items.map((item) => (
                  <article className="uv-cart-item" key={item.productId}>
                    <input
                      type="checkbox"
                      className="uv-item-checkbox"
                      checked={item.selected}
                      onChange={(e) =>
                        onToggleSelected(item.productId, e.target.checked)
                      }
                      aria-label={`Seleccionar ${item.name}`}
                    />

                    <div className="uv-item-thumb">
                      {item.imageUrl ? (
                        <img src={item.imageUrl} alt={item.name} />
                      ) : (
                        <svg
                          width="22"
                          height="22"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <circle cx="9" cy="21" r="1" />
                          <circle cx="20" cy="21" r="1" />
                          <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
                        </svg>
                      )}
                    </div>

                    <div className="uv-item-info">
                      <span className="uv-item-category">{item.category}</span>
                      <h2 className="uv-item-name">{item.name}</h2>
                      <p className="uv-item-meta">{item.description}</p>

                      <div className="uv-item-actions">
                        <button
                          type="button"
                          className="uv-icon-action"
                          onClick={() => onRemoveItem(item.productId)}
                          title="Eliminar producto"
                          aria-label={`Eliminar ${item.name}`}
                        >
                          <svg
                            width="13"
                            height="13"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <polyline points="3 6 5 6 21 6" />
                            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                            <path d="M10 11v6" />
                            <path d="M14 11v6" />
                          </svg>
                        </button>

                        <button
                          type="button"
                          className={`uv-icon-action ${item.favorite ? 'active' : ''}`}
                          onClick={() =>
                            onToggleFavorite(item.productId, !item.favorite)
                          }
                          title="Guardar en favoritos"
                          aria-label={`Favorito ${item.name}`}
                        >
                          <svg
                            width="13"
                            height="13"
                            viewBox="0 0 24 24"
                            fill={item.favorite ? 'currentColor' : 'none'}
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                          </svg>
                        </button>
                      </div>
                    </div>

                    <div className="uv-item-right">
                      <span className="uv-item-price">
                        {formatPrice(item.price * item.quantity)}
                      </span>

                      <div className="uv-qty-block">
                        <div className="uv-qty-control">
                          <button
                            type="button"
                            className="uv-qty-btn"
                            disabled={item.quantity <= 1}
                            onClick={() =>
                              onUpdateQuantity(
                                item.productId,
                                item.quantity - 1,
                              )
                            }
                            aria-label={`Disminuir cantidad de ${item.name}`}
                          >
                            −
                          </button>
                          <span className="uv-qty-value">
                            {padTwoDigits(item.quantity)}
                          </span>
                          <button
                            type="button"
                            className="uv-qty-btn"
                            disabled={
                              stockByProductId[item.productId] !== undefined &&
                              item.quantity >= stockByProductId[item.productId]
                            }
                            onClick={() =>
                              onUpdateQuantity(
                                item.productId,
                                item.quantity + 1,
                              )
                            }
                            aria-label={`Aumentar cantidad de ${item.name}`}
                            title={
                              stockByProductId[item.productId] !== undefined &&
                              item.quantity >= stockByProductId[item.productId]
                                ? `Máximo disponible: ${stockByProductId[item.productId]}`
                                : 'Aumentar cantidad'
                            }
                          >
                            +
                          </button>
                        </div>
                        {stockByProductId[item.productId] !== undefined && (
                          <span className="uv-stock-limit-caption">
                            {item.quantity >= stockByProductId[item.productId]
                              ? `Límite: ${stockByProductId[item.productId]} disp.`
                              : `${stockByProductId[item.productId]} en stock`}
                          </span>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          {/* Right Column: Summary Card with Distance Shipping, Coupons & Payment Hook */}
          <aside className="uv-summary-card" aria-label="Resumen del pedido">
            <h2 className="uv-summary-title">RESUMEN</h2>

            <div className="uv-summary-rows">
              {/* Delivery Address + Distance Calculator */}
              <div className="uv-delivery-address">
                <div className="uv-delivery-header-row">
                  <strong>Dirección y distancia de envío</strong>
                  <button
                    type="button"
                    className="uv-address-link"
                    onClick={onOpenProfile}
                  >
                    + Gestionar direcciones
                  </button>
                </div>

                {addressLoadError && <p role="alert">{addressLoadError}</p>}

                {customerAddresses.length > 0 ? (
                  <>
                    <select
                      value={selectedAddressId}
                      onChange={(event) =>
                        void handleAddressSelection(event.target.value)
                      }
                      aria-label="Dirección donde recibir el pedido"
                    >
                      {customerAddresses.map((address) => {
                        const calc = calculateShippingForAddress(address)
                        return (
                          <option key={address.id} value={address.id}>
                            {address.label} — {address.address} ({calc.distanceKm}{' '}
                            km · {formatPrice(calc.shippingCost)})
                          </option>
                        )
                      })}
                    </select>

                    {/* Distance Slider / Adjuster showing "More distance = Higher shipping cost" */}
                    <div className="uv-cart-distance-box">
                      <div className="uv-cart-distance-row">
                        <span>
                          Distancia desde Campus Univalle:{' '}
                          <strong>{effectiveDistanceCalc.distanceKm} km</strong>
                        </span>
                        <strong>
                          {formatPrice(effectiveDistanceCalc.shippingCost)}
                        </strong>
                      </div>
                      <input
                        type="range"
                        min="0.5"
                        max="30"
                        step="0.5"
                        className="uv-distance-slider"
                        value={effectiveDistanceCalc.distanceKm}
                        onChange={(e) =>
                          setCustomDistanceOverrideKm(Number(e.target.value))
                        }
                        aria-label="Distancia en kilómetros desde Campus Univalle"
                      />
                      <span className="uv-cart-distance-hint">
                        {effectiveDistanceCalc.zoneName} · A mayor distancia,
                        mayor costo de envío
                      </span>
                    </div>
                  </>
                ) : (
                  <p>
                    No tienes direcciones guardadas. Agrega una dirección en tu
                    perfil para calcular el envío.
                  </p>
                )}
              </div>

              <div className="uv-summary-row">
                <span>Total Items</span>
                <strong>{summary.totalItems} Items</strong>
              </div>
              <div className="uv-summary-row">
                <span>Subtotal</span>
                <strong>{formatPrice(summary.subtotal)}</strong>
              </div>
              {summary.discountAmount > 0 && (
                <div className="uv-summary-row discount">
                  <span>Descuento ({summary.promoCode})</span>
                  <strong>-{formatPrice(summary.discountAmount)}</strong>
                </div>
              )}
              <div className="uv-summary-row">
                <span>
                  Est. Envío ({effectiveDistanceCalc.distanceKm} km)
                </span>
                <strong>{formatPrice(displayedShipping)}</strong>
              </div>
              <div className="uv-summary-row tax">
                <span>Impuestos (19%)</span>
                <strong>+{formatPrice(displayedTaxes)}</strong>
              </div>
            </div>

            <div className="uv-summary-total-row">
              <span className="uv-summary-total-label">Total final</span>
              <strong className="uv-summary-total-value">
                {formatPrice(displayedTotalFinal)}
              </strong>
            </div>

            {/* Promo Code Form + Quick Coupon Chips */}
            <form className="uv-promo-form" onSubmit={handlePromoSubmit}>
              <input
                type="text"
                className="uv-promo-input"
                placeholder="Código promo (ej. UNIVALLE10)"
                value={promoInput}
                onChange={(e) => setPromoInput(e.target.value)}
                aria-label="Código promocional"
              />
              <button type="submit" className="uv-promo-btn">
                APLICAR
              </button>
            </form>

            <div className="uv-promo-chips-bar">
              <span>Cupones UV:</span>
              <button
                type="button"
                className={`uv-promo-chip ${summary.promoCode === 'UNIVALLE10' ? 'active' : ''}`}
                onClick={() => void applyCodeDirectly('UNIVALLE10')}
              >
                UNIVALLE10 (-10%)
              </button>
              <button
                type="button"
                className={`uv-promo-chip ${summary.promoCode === 'UV2026' ? 'active' : ''}`}
                onClick={() => void applyCodeDirectly('UV2026')}
              >
                UV2026 (-15%)
              </button>
              {summary.promoCode && (
                <button
                  type="button"
                  className="uv-promo-chip clear"
                  onClick={() => void applyCodeDirectly('')}
                >
                  Quitar
                </button>
              )}
            </div>

            {promoMessage && (
              <p className={`uv-promo-feedback ${promoMessage.type}`}>
                {promoMessage.text}
              </p>
            )}

            {/* Payment method selector for sandbox payment processing */}
            <div className="uv-payment-methods-box">
              <span className="uv-payment-methods-label">
                MÉTODO DE PAGO (SANDBOX)
              </span>
              <div className="uv-payment-options">
                <button
                  type="button"
                  className={`uv-payment-opt ${paymentMethod === 'PSE' ? 'active' : ''}`}
                  onClick={() => setPaymentMethod('PSE')}
                >
                  PSE Institucional
                </button>
                <button
                  type="button"
                  className={`uv-payment-opt ${paymentMethod === 'CARD' ? 'active' : ''}`}
                  onClick={() => setPaymentMethod('CARD')}
                >
                  Tarjeta
                </button>
                <button
                  type="button"
                  className={`uv-payment-opt ${paymentMethod === 'CAMPUS_CASH' ? 'active' : ''}`}
                  onClick={() => setPaymentMethod('CAMPUS_CASH')}
                >
                  Contraentrega UV
                </button>
              </div>
              {/* Demo Payment Fields (UI only — never sent or stored on server) */}
              {paymentMethod === 'CARD' && (
                <div className="uv-payment-demo-form">
                  <div className="uv-payment-field">
                    <div className="uv-payment-field-header">
                      <label htmlFor="uv-demo-card-holder">
                        Nombre en la tarjeta
                      </label>
                      <span className="uv-card-brand-pill">VISA · MC</span>
                    </div>
                    <input
                      id="uv-demo-card-holder"
                      type="text"
                      placeholder="Ej. Estudiante Demo"
                      value={cardHolder}
                      onChange={(e) => setCardHolder(e.target.value)}
                      autoComplete="off"
                    />
                  </div>
                  <div className="uv-payment-field">
                    <label htmlFor="uv-demo-card-number">
                      Número de tarjeta
                    </label>
                    <input
                      id="uv-demo-card-number"
                      type="text"
                      inputMode="numeric"
                      placeholder="4532 1800 9012 3456"
                      value={cardNumber}
                      onChange={(e) =>
                        setCardNumber(formatCardNumberInput(e.target.value))
                      }
                      autoComplete="off"
                    />
                  </div>
                  <div className="uv-payment-field-row">
                    <div className="uv-payment-field">
                      <label htmlFor="uv-demo-card-exp">Vencimiento</label>
                      <input
                        id="uv-demo-card-exp"
                        type="text"
                        inputMode="numeric"
                        placeholder="MM/AA"
                        value={cardExpiry}
                        onChange={(e) =>
                          setCardExpiry(formatExpiryInput(e.target.value))
                        }
                        autoComplete="off"
                      />
                    </div>
                    <div className="uv-payment-field">
                      <label htmlFor="uv-demo-card-cvv">CVV</label>
                      <input
                        id="uv-demo-card-cvv"
                        type="password"
                        inputMode="numeric"
                        maxLength={4}
                        placeholder="•••"
                        value={cardCvv}
                        onChange={(e) =>
                          setCardCvv(e.target.value.replace(/\D/g, '').slice(0, 4))
                        }
                        autoComplete="off"
                      />
                    </div>
                  </div>
                </div>
              )}

              {paymentMethod === 'PSE' && (
                <div className="uv-payment-demo-form">
                  <div className="uv-payment-field">
                    <label htmlFor="uv-demo-pse-bank">Entidad bancaria</label>
                    <select
                      id="uv-demo-pse-bank"
                      value={pseBank}
                      onChange={(e) => setPseBank(e.target.value)}
                    >
                      <option value="Bancolombia">Bancolombia</option>
                      <option value="Davivienda">Davivienda</option>
                      <option value="Banco de Bogotá">Banco de Bogotá</option>
                      <option value="BBVA Colombia">BBVA Colombia</option>
                      <option value="Nequi">Nequi</option>
                      <option value="Banco de Occidente">Banco de Occidente</option>
                      <option value="Banco Popular">Banco Popular</option>
                    </select>
                  </div>
                  <div className="uv-payment-field-row">
                    <div className="uv-payment-field">
                      <label htmlFor="uv-demo-pse-person">Tipo persona</label>
                      <select
                        id="uv-demo-pse-person"
                        value={psePersonType}
                        onChange={(e) => setPsePersonType(e.target.value)}
                      >
                        <option value="Natural">Natural</option>
                        <option value="Jurídica">Jurídica</option>
                      </select>
                    </div>
                    <div className="uv-payment-field">
                      <label htmlFor="uv-demo-pse-doc">Documento (CC/TI)</label>
                      <input
                        id="uv-demo-pse-doc"
                        type="text"
                        inputMode="numeric"
                        placeholder="1107000000"
                        value={pseDocument}
                        onChange={(e) =>
                          setPseDocument(e.target.value.replace(/\D/g, '').slice(0, 14))
                        }
                      />
                    </div>
                  </div>
                  <div className="uv-payment-field">
                    <label htmlFor="uv-demo-pse-email">Correo registrado PSE</label>
                    <input
                      id="uv-demo-pse-email"
                      type="email"
                      placeholder="nombre@correounivalle.edu.co"
                      value={pseEmail}
                      onChange={(e) => setPseEmail(e.target.value)}
                    />
                  </div>
                </div>
              )}

              {paymentMethod === 'CAMPUS_CASH' && (
                <div className="uv-payment-demo-form">
                  <div className="uv-payment-field">
                    <label htmlFor="uv-demo-cash-point">
                      Punto de entrega / encuentro
                    </label>
                    <select
                      id="uv-demo-cash-point"
                      value={cashPoint}
                      onChange={(e) => setCashPoint(e.target.value)}
                    >
                      <option value="En mi dirección seleccionada">
                        En mi dirección seleccionada
                      </option>
                      <option value="Campus Meléndez — Portería Pasoancho">
                        Campus Meléndez — Portería Pasoancho
                      </option>
                      <option value="Campus Meléndez — Plazoleta Ingenierías">
                        Campus Meléndez — Plazoleta Ingenierías
                      </option>
                      <option value="Campus San Fernando">
                        Campus San Fernando
                      </option>
                    </select>
                  </div>
                  <div className="uv-payment-field-row">
                    <div className="uv-payment-field">
                      <label htmlFor="uv-demo-cash-form">Pagar al recibir con</label>
                      <select
                        id="uv-demo-cash-form"
                        value={cashPayForm}
                        onChange={(e) => setCashPayForm(e.target.value)}
                      >
                        <option value="Efectivo exacto">Efectivo exacto</option>
                        <option value="Nequi / Daviplata">Nequi / Daviplata</option>
                      </select>
                    </div>
                    <div className="uv-payment-field">
                      <label htmlFor="uv-demo-cash-note">Nota / Celular</label>
                      <input
                        id="uv-demo-cash-note"
                        type="text"
                        placeholder="Ej. 300 123 4567"
                        value={cashNote}
                        onChange={(e) => setCashNote(e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              )}

              <p className="uv-payment-demo-disclaimer">
                Modo demo: campos solo visuales, no se realizan cobros ni se
                almacenan datos de pago reales.
              </p>
            </div>

            {isAuthenticated ? (
              <button
                type="button"
                className="uv-checkout-primary-btn"
                disabled={summary.totalItems === 0 || submitting}
                onClick={() => void handleProcessCheckout('AUTHENTICATED')}
              >
                {submitting ? 'PROCESANDO...' : 'PROCEDER AL PAGO'}
              </button>
            ) : (
              <button
                type="button"
                className="uv-checkout-primary-btn"
                onClick={onGoToLogin}
              >
                INICIAR SESIÓN PARA COMPRAR
              </button>
            )}
          </aside>
        </div>
      </main>
    </div>
  )
}

export default CartPage
