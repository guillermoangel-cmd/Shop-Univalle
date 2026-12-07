import { ForbiddenException } from '@nestjs/common';
import { ProcessPaymentUseCase } from './process-payment.use-case.js';
import { PaymentEntity } from '../domain/payment.entity.js';
import type {
  PaymentOrderClient,
  PaymentProvider,
  PaymentRepository,
} from '../domain/payment.ports.js';

describe('ProcessPaymentUseCase', () => {
  const order = {
    id: 'order-1',
    orderNumber: 'UV-123',
    userId: 'user-1',
    totalFinal: 42000,
    status: 'PENDING_PAYMENT' as const,
    paymentId: null,
  };

  function createUseCase(providerStatus: 'APPROVED' | 'PENDING' | 'DECLINED') {
    const payments: PaymentEntity[] = [];
    const repository: PaymentRepository = {
      save: async (payment) => {
        const saved = new PaymentEntity(
          'payment-1',
          payment.idempotencyKey,
          payment.orderId,
          payment.orderNumber,
          payment.userId,
          payment.amount,
          payment.currency,
          payment.method,
          payment.status,
          payment.providerReference,
          payment.createdAt,
        );
        payments.push(saved);
        return saved;
      },
      findById: async (id) =>
        payments.find((payment) => payment.id === id) ?? null,
      findByIdempotencyKey: async (key) =>
        payments.find((payment) => payment.idempotencyKey === key) ?? null,
      findLatestByOrderId: async (orderId) =>
        payments.find((payment) => payment.orderId === orderId) ?? null,
      findByUserId: async () => payments,
      markApproved: async (id) => {
        const index = payments.findIndex((payment) => payment.id === id);
        if (index < 0) return null;
        const existing = payments[index];
        const approved = new PaymentEntity(
          existing.id,
          existing.idempotencyKey,
          existing.orderId,
          existing.orderNumber,
          existing.userId,
          existing.amount,
          existing.currency,
          existing.method,
          'APPROVED',
          existing.providerReference,
          existing.createdAt,
        );
        payments[index] = approved;
        return approved;
      },
      markSuperseded: async (id) => {
        const index = payments.findIndex((payment) => payment.id === id);
        if (index < 0 || payments[index].status !== 'PENDING') return null;
        const pending = payments[index];
        const superseded = new PaymentEntity(
          pending.id,
          pending.idempotencyKey,
          pending.orderId,
          pending.orderNumber,
          pending.userId,
          pending.amount,
          pending.currency,
          pending.method,
          'SUPERSEDED',
          pending.providerReference,
          pending.createdAt,
        );
        payments[index] = superseded;
        return superseded;
      },
    };
    const orderClient: PaymentOrderClient = {
      findOrder: async () => order,
      markOrderPaid: async (orderId, paymentId) => ({
        ...order,
        id: orderId,
        status: 'PAID',
        paymentId,
      }),
    };
    const provider: PaymentProvider = {
      process: async () => ({
        status: providerStatus,
        reference: 'SIM-test',
      }),
    };
    return {
      useCase: new ProcessPaymentUseCase(repository, orderClient, provider),
      payments,
    };
  }

  it('uses the order total and marks an approved payment as paid', async () => {
    const { useCase, payments } = createUseCase('APPROVED');
    const result = await useCase.execute('order-1', 'user-1', 'PSE', 'idem-1');

    expect(result.orderStatus).toBe('PAID');
    expect(result.payment.amount).toBe(42000);
    expect(result.payment.status).toBe('APPROVED');
    expect(payments).toHaveLength(1);
  });

  it('keeps campus cash pending without marking the order paid', async () => {
    const { useCase } = createUseCase('PENDING');
    const result = await useCase.execute(
      'order-1',
      'user-1',
      'CAMPUS_CASH',
      'idem-2',
    );

    expect(result.orderStatus).toBe('PENDING_PAYMENT');
    expect(result.payment.status).toBe('PENDING');
  });

  it('replaces pending campus cash when the buyer pays by card or PSE', async () => {
    const { useCase, payments } = createUseCase('APPROVED');
    payments.push(
      new PaymentEntity(
        'cash-payment',
        'cash-key',
        'order-1',
        'UV-123',
        'user-1',
        42000,
        'COP',
        'CAMPUS_CASH',
        'PENDING',
        'SIM-cash',
        new Date(),
      ),
    );

    const result = await useCase.execute(
      'order-1',
      'user-1',
      'PSE',
      'new-key',
    );

    expect(payments[0].status).toBe('SUPERSEDED');
    expect(result.payment.status).toBe('APPROVED');
    expect(result.orderStatus).toBe('PAID');
  });

  it('returns the original transaction when the idempotency key is repeated', async () => {
    const { useCase, payments } = createUseCase('APPROVED');
    const first = await useCase.execute('order-1', 'user-1', 'PSE', 'idem-4');
    const repeated = await useCase.execute(
      'order-1',
      'user-1',
      'CARD',
      'idem-4',
    );

    expect(repeated.payment.id).toBe(first.payment.id);
    expect(payments).toHaveLength(1);
  });

  it('does not process another user’s order', async () => {
    const { useCase, payments } = createUseCase('APPROVED');

    await expect(
      useCase.execute('order-1', 'user-2', 'CARD', 'idem-3'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(payments).toHaveLength(0);
  });
});
