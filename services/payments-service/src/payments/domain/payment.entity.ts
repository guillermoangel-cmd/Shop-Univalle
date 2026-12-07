export type PaymentMethod = 'PSE' | 'CARD' | 'CAMPUS_CASH';
export type PaymentStatus =
  | 'PROCESSING'
  | 'APPROVED'
  | 'PENDING'
  | 'DECLINED'
  | 'SUPERSEDED';

export class PaymentEntity {
  constructor(
    public readonly id: string | null,
    public readonly idempotencyKey: string,
    public readonly orderId: string,
    public readonly orderNumber: string,
    public readonly userId: string,
    public readonly amount: number,
    public readonly currency: 'COP',
    public readonly method: PaymentMethod,
    public readonly status: PaymentStatus,
    public readonly providerReference: string,
    public readonly createdAt: Date,
  ) {}
}
