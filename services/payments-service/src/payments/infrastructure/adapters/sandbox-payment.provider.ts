import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type {
  PaymentProvider,
  PaymentProviderResult,
} from '../../domain/payment.ports.js';
import type { PaymentMethod } from '../../domain/payment.entity.js';

@Injectable()
export class SandboxPaymentProvider implements PaymentProvider {
  async process(method: PaymentMethod): Promise<PaymentProviderResult> {
    return {
      status: method === 'CAMPUS_CASH' ? 'PENDING' : 'APPROVED',
      reference: `SIM-${randomUUID()}`,
    };
  }
}
