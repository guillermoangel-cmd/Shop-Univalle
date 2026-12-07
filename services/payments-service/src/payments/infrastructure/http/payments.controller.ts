import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  NotFoundException,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ProcessPaymentUseCase } from '../../application/process-payment.use-case.js';
import { ListPaymentsUseCase } from '../../application/list-payments.use-case.js';
import { ConfirmCampusCashPaymentUseCase } from '../../application/confirm-campus-cash-payment.use-case.js';
import type { PaymentMethod } from '../../domain/payment.entity.js';
import {
  PaymentsAuthGuard,
  type AuthenticatedPaymentRequest,
} from './payments-auth.guard.js';

const PAYMENT_METHODS: PaymentMethod[] = ['PSE', 'CARD', 'CAMPUS_CASH'];

@Controller('payments')
@UseGuards(PaymentsAuthGuard)
export class PaymentsController {
  constructor(
    private readonly processPayment: ProcessPaymentUseCase,
    private readonly listPayments: ListPaymentsUseCase,
    private readonly confirmCampusCashPayment: ConfirmCampusCashPaymentUseCase,
  ) {}

  @Post()
  create(
    @Req() request: AuthenticatedPaymentRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new BadRequestException('Los datos del pago no son válidos');
    }
    const input = body as Record<string, unknown>;
    if (typeof input.orderId !== 'string' || !input.orderId.trim()) {
      throw new BadRequestException('El identificador del pedido es obligatorio');
    }
    if (
      typeof input.method !== 'string' ||
      !PAYMENT_METHODS.includes(input.method as PaymentMethod)
    ) {
      throw new BadRequestException('El método de pago no es válido');
    }
    if (
      typeof idempotencyKey !== 'string' ||
      !idempotencyKey.trim() ||
      idempotencyKey.length > 128
    ) {
      throw new BadRequestException('La clave de idempotencia es obligatoria');
    }
    return this.processPayment.execute(
      input.orderId,
      request.user.sub,
      input.method as PaymentMethod,
      idempotencyKey.trim(),
    );
  }

  @Get()
  list(@Req() request: AuthenticatedPaymentRequest) {
    return this.listPayments.execute(request.user.sub);
  }

  @Post(':paymentId/confirm')
  confirmCashPayment(
    @Req() request: AuthenticatedPaymentRequest,
    @Param('paymentId') paymentId: string,
  ) {
    return this.confirmCampusCashPayment.execute(
      paymentId,
      request.user.role,
    );
  }

  @Get('order/:orderId')
  async findByOrder(
    @Req() request: AuthenticatedPaymentRequest,
    @Param('orderId') orderId: string,
  ) {
    const payments = await this.listPayments.execute(request.user.sub);
    const payment = payments.find((item) => item.orderId === orderId);
    if (!payment) {
      throw new NotFoundException('No hay pagos registrados para este pedido');
    }
    return payment;
  }
}
