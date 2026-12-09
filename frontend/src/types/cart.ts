export interface CartItem {
  productId: string
  name: string
  category: string
  description: string
  imageUrl: string
  price: number
  quantity: number
  lineTotal: number
  selected: boolean
  favorite: boolean
}

export interface CartSummary {
  distinctItemsCount: number
  totalItems: number
  subtotal: number
  discountAmount: number
  estimatedShipping: number
  taxRate: number
  taxes: number
  totalFinal: number
  promoCode: string | null
}

export interface CartState {
  id: string | null
  userId: string
  storeProfileId?: string
  items: CartItem[]
  summary: CartSummary
}

export type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'PAID'
  | 'PREPARING'
  | 'SHIPPING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED'

export interface OrderReceipt {
  id: string | null
  orderNumber: string
  userId: string
  storeProfileId: string
  deliveryAddress: string
  checkoutMode: 'AUTHENTICATED' | 'GUEST'
  items: CartItem[]
  totalItems: number
  subtotal: number
  discountAmount: number
  estimatedShipping: number
  taxes: number
  totalFinal: number
  promoCode: string | null
  status: OrderStatus
  createdAt: string
}

export type PaymentMethod = 'PSE' | 'CARD' | 'CAMPUS_CASH'
export type PaymentStatus =
  | 'PROCESSING'
  | 'APPROVED'
  | 'PENDING'
  | 'DECLINED'
  | 'SUPERSEDED'

export interface PaymentReceipt {
  id: string | null
  idempotencyKey: string
  orderId: string
  orderNumber: string
  userId: string
  amount: number
  currency: 'COP'
  method: PaymentMethod
  status: PaymentStatus
  providerReference: string
  createdAt: string
}

export interface PaymentResult {
  payment: PaymentReceipt
  orderStatus: 'PENDING_PAYMENT' | 'PAID'
}
