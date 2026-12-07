import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpException,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';

@Controller('api/payments')
export class PaymentsController {
  private readonly paymentsServiceUrl: string;

  constructor(
    private readonly http: HttpService,
    config: ConfigService,
  ) {
    this.paymentsServiceUrl =
      config.get<string>('PAYMENTS_SERVICE_URL') ?? 'http://localhost:3007';
  }

  @Post()
  async processPayment(
    @Body() body: unknown,
    @Headers('authorization') authorization?: string,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new BadRequestException('Los datos del pago no son válidos');
    }
    if (!idempotencyKey?.trim()) {
      throw new BadRequestException('La clave de idempotencia es obligatoria');
    }
    try {
      const response = await firstValueFrom(
        this.http.post(`${this.paymentsServiceUrl}/payments`, body, {
          headers: {
            authorization,
            'idempotency-key': idempotencyKey,
          },
        }),
      );
      return response.data;
    } catch (error) {
      this.rethrowError(error);
    }
  }

  @Get()
  async listPayments(@Headers('authorization') authorization?: string) {
    try {
      const response = await firstValueFrom(
        this.http.get(`${this.paymentsServiceUrl}/payments`, {
          headers: authorization ? { authorization } : undefined,
        }),
      );
      return response.data;
    } catch (error) {
      this.rethrowError(error);
    }
  }

  @Post(':paymentId/confirm')
  async confirmCashPayment(
    @Param('paymentId') paymentId: string,
    @Headers('authorization') authorization?: string,
  ) {
    try {
      const response = await firstValueFrom(
        this.http.post(
          `${this.paymentsServiceUrl}/payments/${encodeURIComponent(paymentId)}/confirm`,
          {},
          { headers: authorization ? { authorization } : undefined },
        ),
      );
      return response.data;
    } catch (error) {
      this.rethrowError(error);
    }
  }

  @Get('order/:orderId')
  async getOrderPayment(
    @Param('orderId') orderId: string,
    @Headers('authorization') authorization?: string,
  ) {
    try {
      const response = await firstValueFrom(
        this.http.get(
          `${this.paymentsServiceUrl}/payments/order/${encodeURIComponent(orderId)}`,
          { headers: authorization ? { authorization } : undefined },
        ),
      );
      return response.data;
    } catch (error) {
      this.rethrowError(error);
    }
  }

  private rethrowError(error: unknown): never {
    if (error instanceof HttpException) throw error;
    if (
      typeof error === 'object' &&
      error !== null &&
      'response' in error &&
      error.response &&
      typeof error.response === 'object' &&
      'status' in error.response &&
      'data' in error.response
    ) {
      throw new HttpException(
        error.response.data as Record<string, unknown> | string,
        error.response.status as number,
      );
    }
    throw new HttpException(
      'Error al comunicarse con el servicio de pagos',
      HttpStatus.BAD_GATEWAY,
    );
  }
}
