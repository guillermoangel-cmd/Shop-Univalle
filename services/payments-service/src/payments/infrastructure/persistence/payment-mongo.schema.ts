import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type {
  PaymentMethod,
  PaymentStatus,
} from '../../domain/payment.entity.js';

@Schema({ collection: 'payments', timestamps: true })
export class PaymentMongoDocument {
  @Prop({ required: true, unique: true, trim: true })
  idempotencyKey!: string;

  @Prop({ required: true, trim: true, index: true })
  orderId!: string;

  @Prop({ required: true, trim: true })
  orderNumber!: string;

  @Prop({ required: true, trim: true, index: true })
  userId!: string;

  @Prop({ required: true, min: 0 })
  amount!: number;

  @Prop({ required: true, enum: ['COP'], default: 'COP' })
  currency!: 'COP';

  @Prop({ required: true, enum: ['PSE', 'CARD', 'CAMPUS_CASH'] })
  method!: PaymentMethod;

  @Prop({
    required: true,
    enum: ['PROCESSING', 'APPROVED', 'PENDING', 'DECLINED', 'SUPERSEDED'],
  })
  status!: PaymentStatus;

  @Prop({ required: true, trim: true })
  providerReference!: string;

  createdAt?: Date;
}

export const PaymentMongoSchema =
  SchemaFactory.createForClass(PaymentMongoDocument);

PaymentMongoSchema.index({ orderId: 1, createdAt: -1 });
