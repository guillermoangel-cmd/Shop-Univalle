import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type {
  PaymentOrderClient,
  PaymentRepository,
} from '../domain/payment.ports.js';

export class ConfirmCampusCashPaymentUseCase {
  constructor(
    private readonly paymentRepository: PaymentRepository,
    private readonly orderClient: PaymentOrderClient,
  ) {}

  async execute(paymentId: string, role: string) {
    if (role !== 'ADMINISTRATIVO') {
      throw new ForbiddenException(
        'Solo el personal administrativo puede confirmar recaudos',
      );
    }

    const payment = await this.paymentRepository.findById(paymentId);
    if (!payment) throw new NotFoundException('Pago no encontrado');
    if (payment.method !== 'CAMPUS_CASH') {
      throw new ConflictException(
        'Solo se puede confirmar un pago contraentrega',
      );
    }
    if (payment.status === 'APPROVED') {
      const order = await this.orderClient.findOrder(payment.orderId);
      if (order.status === 'CANCELLED') {
        throw new ConflictException('El pedido fue cancelado');
      }
      if (order.status === 'PAID') {
        return { payment, orderStatus: 'PAID' as const };
      }
      const paidOrder = await this.orderClient.markOrderPaid(
        payment.orderId,
        payment.id ?? payment.providerReference,
      );
      if (paidOrder.status !== 'PAID') {
        throw new ConflictException('El pedido no confirmó el pago');
      }
      return { payment, orderStatus: 'PAID' as const };
    }
    if (payment.status !== 'PENDING' || !payment.id) {
      throw new ConflictException('El pago no está pendiente de confirmación');
    }

    const order = await this.orderClient.findOrder(payment.orderId);
    if (order.status === 'CANCELLED') {
      throw new ConflictException('El pedido fue cancelado');
    }
    const approvedPayment = await this.paymentRepository.markApproved(
      payment.id,
    );
    if (!approvedPayment) {
      throw new ConflictException('El pago cambió; vuelve a consultar el pedido');
    }
    const paidOrder = await this.orderClient.markOrderPaid(
      payment.orderId,
      payment.id,
    );
    if (paidOrder.status !== 'PAID') {
      throw new ConflictException('El pedido no confirmó el pago');
    }

    return { payment: approvedPayment, orderStatus: 'PAID' as const };
  }
}
