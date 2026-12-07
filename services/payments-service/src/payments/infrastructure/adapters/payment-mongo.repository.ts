import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type HydratedDocument, type Model } from 'mongoose';
import { PaymentEntity } from '../../domain/payment.entity.js';
import type { PaymentRepository } from '../../domain/payment.ports.js';
import { PaymentMongoDocument } from '../persistence/payment-mongo.schema.js';

@Injectable()
export class PaymentMongoRepository implements PaymentRepository {
  constructor(
    @InjectModel(PaymentMongoDocument.name)
    private readonly paymentModel: Model<PaymentMongoDocument>,
  ) {}

  async save(payment: PaymentEntity): Promise<PaymentEntity> {
    try {
      const record = await this.paymentModel.create({
        idempotencyKey: payment.idempotencyKey,
        orderId: payment.orderId,
        orderNumber: payment.orderNumber,
        userId: payment.userId,
        amount: payment.amount,
        currency: payment.currency,
        method: payment.method,
        status: payment.status,
        providerReference: payment.providerReference,
      });
      return this.toEntity(record);
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 11000
      ) {
        const existing = await this.findByIdempotencyKey(
          payment.idempotencyKey,
        );
        if (existing) return existing;
      }
      throw error;
    }
  }

  async findByIdempotencyKey(key: string): Promise<PaymentEntity | null> {
    const record = await this.paymentModel.findOne({ idempotencyKey: key }).exec();
    return record ? this.toEntity(record) : null;
  }

  async findById(id: string): Promise<PaymentEntity | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const record = await this.paymentModel.findById(id).exec();
    return record ? this.toEntity(record) : null;
  }

  async findLatestByOrderId(orderId: string): Promise<PaymentEntity | null> {
    const record = await this.paymentModel
      .findOne({ orderId })
      .sort({ createdAt: -1 })
      .exec();
    return record ? this.toEntity(record) : null;
  }

  async findByUserId(userId: string): Promise<PaymentEntity[]> {
    const records = await this.paymentModel
      .find({ userId })
      .sort({ createdAt: -1 })
      .exec();
    return records.map((record) => this.toEntity(record));
  }

  async markApproved(id: string): Promise<PaymentEntity | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const record = await this.paymentModel
      .findOneAndUpdate(
        { _id: id, status: 'PENDING' },
        { $set: { status: 'APPROVED' } },
        { returnDocument: 'after' },
      )
      .exec();
    if (record) return this.toEntity(record);

    const existing = await this.paymentModel.findById(id).exec();
    return existing?.status === 'APPROVED'
      ? this.toEntity(existing)
      : null;
  }

  async markSuperseded(id: string): Promise<PaymentEntity | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const record = await this.paymentModel
      .findOneAndUpdate(
        { _id: id, status: 'PENDING' },
        { $set: { status: 'SUPERSEDED' } },
        { returnDocument: 'after' },
      )
      .exec();
    return record ? this.toEntity(record) : null;
  }

  private toEntity(
    record: HydratedDocument<PaymentMongoDocument>,
  ): PaymentEntity {
    return new PaymentEntity(
      String(record._id),
      record.idempotencyKey,
      record.orderId,
      record.orderNumber,
      record.userId,
      record.amount,
      record.currency,
      record.method,
      record.status,
      record.providerReference,
      record.createdAt ?? new Date(),
    );
  }
}
