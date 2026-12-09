import {
  CartItemEntity,
  InvalidCartError,
} from './cart-item.entity.js';
import type { CartEntity } from './cart.entity.js';

export type CheckoutMode = 'AUTHENTICATED' | 'GUEST';

export const ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'PAID',
  'PREPARING',
  'SHIPPING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

const ALLOWED_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING_PAYMENT: ['PAID', 'CANCELLED'],
  PAID: ['PREPARING', 'SHIPPING', 'CANCELLED'],
  PREPARING: ['SHIPPING', 'CANCELLED'],
  SHIPPING: ['OUT_FOR_DELIVERY', 'DELIVERED'],
  OUT_FOR_DELIVERY: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};

const TAX_RATE = 0.19;

export interface UpdateOrderDetailsInput {
  deliveryAddress?: string;
  removeProductIds?: string[];
}

export class OrderEntity {
  constructor(
    public readonly id: string | null,
    public readonly orderNumber: string,
    public readonly userId: string,
    public readonly checkoutMode: CheckoutMode,
    public readonly items: CartItemEntity[],
    public readonly totalItems: number,
    public readonly subtotal: number,
    public readonly discountAmount: number,
    public readonly estimatedShipping: number,
    public readonly taxes: number,
    public readonly totalFinal: number,
    public readonly promoCode: string | null,
    public readonly status: OrderStatus,
    public readonly createdAt: Date,
    public readonly storeProfileId: string = 'default-store',
    public readonly deliveryAddress: string = '',
    public readonly paymentId: string | null = null,
  ) {}

  isEditable(): boolean {
    return (
      this.status === 'PENDING_PAYMENT' ||
      this.status === 'PAID' ||
      this.status === 'PREPARING'
    );
  }

  markPaid(paymentId: string): OrderEntity {
    return new OrderEntity(
      this.id,
      this.orderNumber,
      this.userId,
      this.checkoutMode,
      this.items,
      this.totalItems,
      this.subtotal,
      this.discountAmount,
      this.estimatedShipping,
      this.taxes,
      this.totalFinal,
      this.promoCode,
      'PAID',
      this.createdAt,
      this.storeProfileId,
      this.deliveryAddress,
      paymentId,
    );
  }

  static createFromCart(
    cart: CartEntity,
    checkoutMode: CheckoutMode = 'AUTHENTICATED',
    deliveryAddress = '',
  ): OrderEntity {
    const selectedItems = cart.items.filter((item) => item.selected);
    if (selectedItems.length === 0) {
      throw new InvalidCartError(
        'Debes seleccionar al menos un producto para procesar el pedido',
      );
    }

    const summary = cart.getSummary();
    const orderNumber = `UV-${Date.now().toString(36).toUpperCase()}`;

    return new OrderEntity(
      null,
      orderNumber,
      cart.userId,
      checkoutMode,
      selectedItems,
      summary.totalItems,
      summary.subtotal,
      summary.discountAmount,
      summary.estimatedShipping,
      summary.taxes,
      summary.totalFinal,
      summary.promoCode,
      'PENDING_PAYMENT',
      new Date(),
      cart.storeProfileId,
      deliveryAddress,
    );
  }

  withStatus(nextStatus: OrderStatus): OrderEntity {
    if (!ORDER_STATUSES.includes(nextStatus)) {
      throw new InvalidCartError('El estado de orden indicado no es válido');
    }
    if (this.status === nextStatus) {
      return this;
    }
    if (this.status === 'CANCELLED') {
      throw new InvalidCartError(
        'No se puede modificar el estado de un pedido cancelado',
      );
    }
    if (this.status === 'DELIVERED') {
      throw new InvalidCartError(
        'Este pedido ya fue entregado y no puede cambiar de estado',
      );
    }
    const allowed = ALLOWED_TRANSITIONS[this.status];
    if (!allowed.includes(nextStatus)) {
      if (nextStatus === 'CANCELLED') {
        throw new InvalidCartError(
          'No se puede cancelar un pedido que ya está en envío o reparto',
        );
      }
      throw new InvalidCartError(
        `No se puede cambiar el pedido de "${this.status}" a "${nextStatus}"`,
      );
    }
    return new OrderEntity(
      this.id,
      this.orderNumber,
      this.userId,
      this.checkoutMode,
      this.items,
      this.totalItems,
      this.subtotal,
      this.discountAmount,
      this.estimatedShipping,
      this.taxes,
      this.totalFinal,
      this.promoCode,
      nextStatus,
      this.createdAt,
      this.storeProfileId,
      this.deliveryAddress,
      this.paymentId,
    );
  }

  withDetailsUpdate(input: UpdateOrderDetailsInput): {
    order: OrderEntity;
    removedItems: CartItemEntity[];
  } {
    if (!this.isEditable()) {
      throw new InvalidCartError(
        'Este pedido ya salió a envío y no se puede modificar',
      );
    }

    let nextAddress = this.deliveryAddress;
    if (input.deliveryAddress !== undefined) {
      if (
        typeof input.deliveryAddress !== 'string' ||
        !input.deliveryAddress.trim() ||
        input.deliveryAddress.trim().length > 300
      ) {
        throw new InvalidCartError(
          'Ingresa una dirección de entrega válida (máximo 300 caracteres)',
        );
      }
      nextAddress = input.deliveryAddress.trim();
    }

    const toRemoveSet = new Set(
      Array.isArray(input.removeProductIds)
        ? input.removeProductIds.filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0,
          )
        : [],
    );

    const removedItems = this.items.filter((item) =>
      toRemoveSet.has(item.productId),
    );
    const remainingItems = this.items.filter(
      (item) => !toRemoveSet.has(item.productId),
    );

    if (remainingItems.length === 0) {
      throw new InvalidCartError(
        'El pedido debe conservar al menos un producto. Si ya no deseas ninguno, cancela el pedido completo.',
      );
    }

    const discountRate =
      this.subtotal > 0 ? this.discountAmount / this.subtotal : 0;
    const totalItems = remainingItems.reduce(
      (sum, item) => sum + item.quantity,
      0,
    );
    const subtotal = remainingItems.reduce(
      (sum, item) => sum + item.getLineTotal(),
      0,
    );
    const discountAmount = Math.round(subtotal * discountRate);
    const netSubtotal = Math.max(0, subtotal - discountAmount);
    const taxes = Math.round(netSubtotal * TAX_RATE);
    const totalFinal = netSubtotal + this.estimatedShipping + taxes;

    const updatedOrder = new OrderEntity(
      this.id,
      this.orderNumber,
      this.userId,
      this.checkoutMode,
      remainingItems,
      totalItems,
      subtotal,
      discountAmount,
      this.estimatedShipping,
      taxes,
      totalFinal,
      this.promoCode,
      this.status,
      this.createdAt,
      this.storeProfileId,
      nextAddress,
      this.paymentId,
    );

    return { order: updatedOrder, removedItems };
  }
}
