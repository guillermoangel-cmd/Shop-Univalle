import {
  BadGatewayException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';
import type {
  PaymentOrder,
  PaymentOrderClient,
} from '../../domain/payment.ports.js';

@Injectable()
export class OrdersHttpAdapter implements PaymentOrderClient {
  private readonly ordersServiceUrl: string;

  constructor(
    private readonly http: HttpService,
    config: ConfigService,
  ) {
    this.ordersServiceUrl =
      config.get<string>('ORDERS_SERVICE_URL') ?? 'http://localhost:3004';
  }

  async findOrder(orderId: string): Promise<PaymentOrder> {
    try {
      const response = await firstValueFrom(
        this.http.get<PaymentOrder>(
          `${this.ordersServiceUrl}/internal/orders/${encodeURIComponent(orderId)}`,
          { headers: this.internalHeaders() },
        ),
      );
      return response.data;
    } catch (error) {
      this.rethrow(error, 'No se pudo consultar el pedido');
    }
  }

  async markOrderPaid(
    orderId: string,
    paymentId: string,
  ): Promise<PaymentOrder> {
    try {
      const response = await firstValueFrom(
        this.http.patch<PaymentOrder>(
          `${this.ordersServiceUrl}/internal/orders/${encodeURIComponent(orderId)}/payment`,
          { paymentId },
          { headers: this.internalHeaders() },
        ),
      );
      return response.data;
    } catch (error) {
      this.rethrow(error, 'No se pudo actualizar el estado del pedido');
    }
  }

  private internalHeaders(): Record<string, string> {
    const token = this.getInternalToken();
    return { 'x-internal-service-token': token };
  }

  private getInternalToken(): string {
    const token = process.env.JWT_SECRET;
    if (!token) {
      throw new Error('JWT_SECRET debe configurarse en payments-service');
    }
    return token;
  }

  private rethrow(error: unknown, message: string): never {
    if (error instanceof HttpException) throw error;
    if (
      typeof error === 'object' &&
      error !== null &&
      'response' in error &&
      error.response &&
      typeof error.response === 'object' &&
      'status' in error.response
    ) {
      if (error.response.status === 404) {
        throw new NotFoundException('Pedido no encontrado');
      }
      if (error.response.status === 409) {
        throw new HttpException(
          'El pedido no está pendiente o ya fue asociado a otro pago',
          409,
        );
      }
    }
    throw new BadGatewayException(message);
  }
}
