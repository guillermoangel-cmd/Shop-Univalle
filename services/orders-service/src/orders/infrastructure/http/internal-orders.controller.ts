import {
  Body,
  BadRequestException,
  ConflictException,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  UseGuards,
} from '@nestjs/common';
import type { OrderRepository } from '../../domain/ports/order.repository.js';
import { ORDER_REPOSITORY } from '../../domain/ports/order.repository.js';
import { InternalServiceGuard } from './internal-service.guard.js';

@Controller('internal/orders')
@UseGuards(InternalServiceGuard)
export class InternalOrdersController {
  constructor(
    @Inject(ORDER_REPOSITORY)
    private readonly orderRepository: OrderRepository,
  ) {}

  @Get(':orderId')
  async findOrder(@Param('orderId') orderId: string) {
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundException('Pedido no encontrado');
    return order;
  }

  @Patch(':orderId/payment')
  async markPaid(
    @Param('orderId') orderId: string,
    @Body() body: { paymentId?: unknown },
  ) {
    if (typeof body?.paymentId !== 'string' || !body.paymentId.trim()) {
      throw new BadRequestException('El identificador del pago no es válido');
    }
    const order = await this.orderRepository.markPaidById(
      orderId,
      body.paymentId,
    );
    if (!order) {
      throw new ConflictException(
        'El pedido no está pendiente o ya fue asociado a otro pago',
      );
    }
    return order;
  }
}
