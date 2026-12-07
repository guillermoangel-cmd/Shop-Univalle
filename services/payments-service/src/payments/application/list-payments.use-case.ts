import type { PaymentRepository } from '../domain/payment.ports.js';

export class ListPaymentsUseCase {
  constructor(private readonly paymentRepository: PaymentRepository) {}

  execute(userId: string) {
    return this.paymentRepository.findByUserId(userId);
  }
}
