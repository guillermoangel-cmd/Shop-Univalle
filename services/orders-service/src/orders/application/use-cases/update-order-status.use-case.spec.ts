import { describe, expect, it } from '@jest/globals';
import {
  CartItemEntity,
  InvalidCartError,
} from '../../domain/entities/cart-item.entity.js';
import {
  OrderEntity,
  type OrderStatus,
} from '../../domain/entities/order.entity.js';
import type { OrderRepository } from '../../domain/ports/order.repository.js';
import { OrderForbiddenError } from '../errors/order.errors.js';
import { UpdateOrderStatusUseCase } from './update-order-status.use-case.js';
import { UpdateOrderUseCase } from './update-order.use-case.js';

describe('Order lifecycle & editing use cases', () => {
  const buildOrder = (status: OrderStatus = 'PAID') =>
    new OrderEntity(
      'order-1',
      'UV-TEST1',
      'user-1',
      'AUTHENTICATED',
      [
        new CartItemEntity(
          'prod-1',
          'Camiseta UV',
          'Ropa',
          'Talla: M',
          '',
          40000,
          1,
          true,
          false,
        ),
        new CartItemEntity(
          'prod-2',
          'Cadena UV',
          'Accesorios',
          'Oro',
          '',
          60000,
          1,
          true,
          false,
        ),
      ],
      2,
      100000,
      10000,
      5000,
      17100,
      112100,
      'UNIVALLE10',
      status,
      new Date(),
      'default-store',
      'Campus Meléndez',
    );

  it('progresses an order from PAID through PREPARING, SHIPPING, OUT_FOR_DELIVERY to DELIVERED', async () => {
    let stored = buildOrder('PAID');
    const repo: OrderRepository = {
      save: async (o) => o,
      findByUserId: async () => [stored],
      findById: async () => stored,
      updateStatus: async (_id, status) => {
        stored = stored.withStatus(status);
        return stored;
      },
      updateOrder: async (o) => {
        stored = o;
        return stored;
      },
      markPaidById: async () => null,
    };

    const useCase = new UpdateOrderStatusUseCase(repo);
    await useCase.execute('order-1', 'PREPARING', 'user-1', 'ESTUDIANTE');
    expect(stored.status).toBe('PREPARING');

    await useCase.execute('order-1', 'SHIPPING', 'user-1', 'ESTUDIANTE');
    expect(stored.status).toBe('SHIPPING');

    await useCase.execute('order-1', 'OUT_FOR_DELIVERY', 'user-1', 'ESTUDIANTE');
    expect(stored.status).toBe('OUT_FOR_DELIVERY');

    await useCase.execute('order-1', 'DELIVERED', 'user-1', 'ESTUDIANTE');
    expect(stored.status).toBe('DELIVERED');
  });

  it('allows cancelling while PAID or PREPARING, but blocks cancelling once SHIPPING', async () => {
    let stored = buildOrder('PAID');
    const repo: OrderRepository = {
      save: async (o) => o,
      findByUserId: async () => [stored],
      findById: async () => stored,
      updateStatus: async (_id, status) => {
        stored = stored.withStatus(status);
        return stored;
      },
      updateOrder: async (o) => o,
      markPaidById: async () => null,
    };

    const useCase = new UpdateOrderStatusUseCase(repo);
    const cancelled = await useCase.execute('order-1', 'CANCELLED', 'user-1', 'ESTUDIANTE');
    expect(cancelled.previousStatus).toBe('PAID');
    expect(cancelled.order.status).toBe('CANCELLED');

    stored = buildOrder('SHIPPING');
    await expect(
      useCase.execute('order-1', 'CANCELLED', 'user-1', 'ESTUDIANTE'),
    ).rejects.toThrow(InvalidCartError);
  });

  it('edits delivery address and removes an item before SHIPPING, recalculating totals', async () => {
    let stored = buildOrder('PREPARING');
    const repo: OrderRepository = {
      save: async (o) => o,
      findByUserId: async () => [stored],
      findById: async () => stored,
      updateStatus: async () => stored,
      updateOrder: async (o) => {
        stored = o;
        return stored;
      },
      markPaidById: async () => null,
    };

    const updateUseCase = new UpdateOrderUseCase(repo);
    const result = await updateUseCase.execute(
      'order-1',
      {
        deliveryAddress: 'Casa Nueva · Calle 10 #20-30',
        removeProductIds: ['prod-2'],
      },
      'user-1',
      'ESTUDIANTE',
    );

    expect(result.removedItems).toHaveLength(1);
    expect(result.removedItems[0].productId).toBe('prod-2');
    expect(result.order.deliveryAddress).toBe('Casa Nueva · Calle 10 #20-30');
    expect(result.order.items).toHaveLength(1);
    expect(result.order.subtotal).toBe(40000);
    expect(result.order.discountAmount).toBe(4000); // preserves 10% coupon ratio
    expect(result.order.taxes).toBe(6840); // 19% of 36.000
    expect(result.order.totalFinal).toBe(36000 + 5000 + 6840);
  });

  it('blocks editing an order once it enters SHIPPING', async () => {
    const stored = buildOrder('SHIPPING');
    const repo: OrderRepository = {
      save: async (o) => o,
      findByUserId: async () => [stored],
      findById: async () => stored,
      updateStatus: async () => stored,
      updateOrder: async (o) => o,
      markPaidById: async () => null,
    };

    const updateUseCase = new UpdateOrderUseCase(repo);
    await expect(
      updateUseCase.execute(
        'order-1',
        { deliveryAddress: 'Otra dirección' },
        'user-1',
        'ESTUDIANTE',
      ),
    ).rejects.toThrow(InvalidCartError);
  });

  it('blocks non-owners who are not administrators', async () => {
    const stored = buildOrder('PENDING_PAYMENT');
    const repo: OrderRepository = {
      save: async (o) => o,
      findByUserId: async () => [stored],
      findById: async () => stored,
      updateStatus: async () => stored,
      updateOrder: async (o) => o,
      markPaidById: async () => null,
    };

    const useCase = new UpdateOrderStatusUseCase(repo);
    await expect(
      useCase.execute('order-1', 'CANCELLED', 'other-user', 'ESTUDIANTE'),
    ).rejects.toThrow(OrderForbiddenError);
  });
});
