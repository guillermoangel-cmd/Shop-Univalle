import type { CartItemEntity } from '../../domain/entities/cart-item.entity.js';
import type {
  OrderEntity,
  UpdateOrderDetailsInput,
} from '../../domain/entities/order.entity.js';
import type { OrderRepository } from '../../domain/ports/order.repository.js';
import {
  OrderForbiddenError,
  OrderNotFoundError,
} from '../errors/order.errors.js';

export interface UpdateOrderResult {
  order: OrderEntity;
  removedItems: CartItemEntity[];
}

export class UpdateOrderUseCase {
  constructor(private readonly orderRepository: OrderRepository) {}

  async execute(
    orderId: string,
    input: UpdateOrderDetailsInput,
    requesterId: string,
    requesterRole?: string,
  ): Promise<UpdateOrderResult> {
    const existing = await this.orderRepository.findById(orderId);
    if (!existing) {
      throw new OrderNotFoundError('Pedido no encontrado');
    }
    const isAdmin =
      requesterRole === 'ADMINISTRATIVO' || requesterRole === 'ADMINISTRADOR';
    if (existing.userId !== requesterId && !isAdmin) {
      throw new OrderForbiddenError(
        'No tienes permiso para editar este pedido',
      );
    }

    const { order, removedItems } = existing.withDetailsUpdate(input);
    const saved = await this.orderRepository.updateOrder(order);
    if (!saved) {
      throw new OrderNotFoundError('Pedido no encontrado');
    }
    return { order: saved, removedItems };
  }
}
