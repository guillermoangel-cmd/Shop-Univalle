import { ForbiddenException } from '@nestjs/common';
import { ConfirmCampusCashPaymentUseCase } from './confirm-campus-cash-payment.use-case.js';
import { PaymentEntity } from '../domain/payment.entity.js';
import type {
  PaymentOrderClient,
  PaymentRepository,
} from '../domain/payment.ports.js';

describe('ConfirmCampusCashPaymentUseCase', () => {
  it('only lets administrative users settle a pending campus cash payment', async () => {
    const pending = new PaymentEntity(
      'payment-1',
      'idem-1',
      'order-1',
      'UV-123',
      'user-1',
      12000,
      'COP',
      'CAMPUS_CASH',
      'PENDING',
      'SIM-test',
      new Date(),
    );
    let orderPaid = false;
    const repository: PaymentRepository = {
      save: async () => pending,
      findById: async () => pending,
      findByIdempotencyKey: async () => null,
      findLatestByOrderId: async () => pending,
      findByUserId: async () => [pending],
      markApproved: async () =>
        new PaymentEntity(
          pending.id,
          pending.idempotencyKey,
          pending.orderId,
          pending.orderNumber,
          pending.userId,
          pending.amount,
          pending.currency,
          pending.method,
          'APPROVED',
          pending.providerReference,
          pending.createdAt,
        ),
      markSuperseded: async () => null,
    };
    const orderClient: PaymentOrderClient = {
      findOrder: async () => ({
        id: 'order-1',
        orderNumber: 'UV-123',
        userId: 'user-1',
        totalFinal: 12000,
        status: orderPaid ? 'PAID' : 'PENDING_PAYMENT',
        paymentId: orderPaid ? 'payment-1' : null,
      }),
      markOrderPaid: async () => {
        orderPaid = true;
        return {
          id: 'order-1',
          orderNumber: 'UV-123',
          userId: 'user-1',
          totalFinal: 12000,
          status: 'PAID',
          paymentId: 'payment-1',
        };
      },
    };
    const useCase = new ConfirmCampusCashPaymentUseCase(
      repository,
      orderClient,
    );

    await expect(useCase.execute('payment-1', 'ESTUDIANTE')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(orderPaid).toBe(false);

    const result = await useCase.execute('payment-1', 'ADMINISTRATIVO');
    expect(orderPaid).toBe(true);
    expect(result.orderStatus).toBe('PAID');
    expect(result.payment.status).toBe('APPROVED');
  });
});
