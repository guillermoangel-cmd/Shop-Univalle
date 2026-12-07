import type {
  PaymentEntity,
  PaymentMethod,
  PaymentStatus,
} from './payment.entity.js';

export const PAYMENT_REPOSITORY = Symbol('PAYMENT_REPOSITORY');
export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');
export const PAYMENT_ORDER_CLIENT = Symbol('PAYMENT_ORDER_CLIENT');

export interface PaymentRepository {
  save(payment: PaymentEntity): Promise<PaymentEntity>;
  findById(id: string): Promise<PaymentEntity | null>;
  findByIdempotencyKey(key: string): Promise<PaymentEntity | null>;
  findLatestByOrderId(orderId: string): Promise<PaymentEntity | null>;
  findByUserId(userId: string): Promise<PaymentEntity[]>;
  markApproved(id: string): Promise<PaymentEntity | null>;
  markSuperseded(id: string): Promise<PaymentEntity | null>;
}

export interface PaymentOrder {
  id: string;
  orderNumber: string;
  userId: string;
  totalFinal: number;
  status: 'PENDING_PAYMENT' | 'PAID' | 'CANCELLED';
  paymentId: string | null;
}

export interface PaymentOrderClient {
  findOrder(orderId: string): Promise<PaymentOrder>;
  markOrderPaid(orderId: string, paymentId: string): Promise<PaymentOrder>;
}

export interface PaymentProviderResult {
  status: Extract<PaymentStatus, 'APPROVED' | 'PENDING' | 'DECLINED'>;
  reference: string;
}

export interface PaymentProvider {
  process(method: PaymentMethod): Promise<PaymentProviderResult>;
}
