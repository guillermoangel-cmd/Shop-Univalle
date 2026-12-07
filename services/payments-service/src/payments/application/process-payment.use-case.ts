import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PaymentEntity, type PaymentMethod } from '../domain/payment.entity.js';
import type {
  PaymentOrderClient,
  PaymentProvider,
  PaymentRepository,
} from '../domain/payment.ports.js';

export interface ProcessPaymentResult {
  payment: PaymentEntity;
  orderStatus: 'PENDING_PAYMENT' | 'PAID';
}

export class ProcessPaymentUseCase {
  constructor(
    private readonly paymentRepository: PaymentRepository,
    private readonly orderClient: PaymentOrderClient,
    private readonly provider: PaymentProvider,
  ) {}

  async execute(
    orderId: string,
    userId: string,
    method: PaymentMethod,
    idempotencyKey: string,
  ): Promise<ProcessPaymentResult> {
    if (!orderId.trim() || !idempotencyKey.trim()) {
      throw new BadRequestException(
        'El pedido y la clave de idempotencia son obligatorios',
      );
    }

    const order = await this.orderClient.findOrder(orderId);
    if (order.userId !== userId) {
      throw new ForbiddenException('El pedido no pertenece a este usuario');
    }
    if (order.status === 'CANCELLED') {
      throw new ConflictException('El pedido fue cancelado');
    }
    if (!Number.isSafeInteger(order.totalFinal) || order.totalFinal < 0) {
      throw new ConflictException('El total guardado del pedido no es válido');
    }

    const repeated = await this.paymentRepository.findByIdempotencyKey(
      idempotencyKey,
    );
    if (repeated) {
      if (repeated.orderId !== orderId || repeated.userId !== userId) {
        throw new ConflictException(
          'La clave de idempotencia ya se usó en otra operación',
        );
      }
      return this.reconcileApprovedPayment(repeated, order.status);
    }

    const latest = await this.paymentRepository.findLatestByOrderId(orderId);
    if (
      latest &&
      ['APPROVED', 'PROCESSING'].includes(latest.status)
    ) {
      return this.reconcileApprovedPayment(latest, order.status);
    }
    if (latest?.status === 'PENDING') {
      if (latest.method === method) {
        return { payment: latest, orderStatus: order.status };
      }
      if (!latest.id || !(await this.paymentRepository.markSuperseded(latest.id))) {
        const current = await this.paymentRepository.findLatestByOrderId(
          orderId,
        );
        if (current?.status === 'APPROVED') {
          return this.reconcileApprovedPayment(current, order.status);
        }
        throw new ConflictException(
          'El pago pendiente cambió; vuelve a consultar el pedido',
        );
      }
    }
    if (order.status !== 'PENDING_PAYMENT') {
      throw new ConflictException('El pedido no está pendiente de pago');
    }

    const result = await this.provider.process(method);
    const payment = await this.paymentRepository.save(
      new PaymentEntity(
        null,
        idempotencyKey,
        order.id,
        order.orderNumber,
        userId,
        order.totalFinal,
        'COP',
        method,
        result.status,
        result.reference,
        new Date(),
      ),
    );

    if (payment.status !== 'APPROVED') {
      return { payment, orderStatus: order.status };
    }

    const paidOrder = await this.orderClient.markOrderPaid(
      order.id,
      payment.id ?? payment.providerReference,
    );
    if (paidOrder.status !== 'PAID') {
      throw new ConflictException('El pedido no confirmó el pago');
    }
    return { payment, orderStatus: paidOrder.status };
  }

  private async reconcileApprovedPayment(
    payment: PaymentEntity,
    orderStatus: 'PENDING_PAYMENT' | 'PAID',
  ): Promise<ProcessPaymentResult> {
    if (payment.status !== 'APPROVED') {
      return { payment, orderStatus };
    }
    if (orderStatus === 'PAID') {
      return { payment, orderStatus: 'PAID' };
    }
    if (!payment.id) {
      throw new NotFoundException('No se pudo identificar la transacción');
    }
    const paidOrder = await this.orderClient.markOrderPaid(
      payment.orderId,
      payment.id,
    );
    if (paidOrder.status !== 'PAID') {
      throw new ConflictException('El pedido no confirmó el pago');
    }
    return { payment, orderStatus: paidOrder.status };
  }
}
