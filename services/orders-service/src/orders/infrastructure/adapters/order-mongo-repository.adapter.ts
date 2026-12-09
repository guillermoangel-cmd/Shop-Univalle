import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type HydratedDocument, type Model } from 'mongoose';
import { CartItemEntity } from '../../domain/entities/cart-item.entity.js';
import { OrderEntity, type OrderStatus } from '../../domain/entities/order.entity.js';
import type { OrderRepository } from '../../domain/ports/order.repository.js';
import { OrderMongoDocument } from '../persistence/order-mongo.schema.js';

@Injectable()
export class OrderMongoRepositoryAdapter implements OrderRepository {
  private readonly memoryOrders: OrderEntity[] = [];

  constructor(
    @InjectModel(OrderMongoDocument.name)
    private readonly orderModel: Model<OrderMongoDocument>,
  ) {}

  private isMongoConnected(): boolean {
    return Number(this.orderModel?.db?.readyState) === 1;
  }

  async save(order: OrderEntity): Promise<OrderEntity> {
    if (!this.isMongoConnected()) {
      const saved = new OrderEntity(
        order.id ?? `mem-ord-${Date.now()}`,
        order.orderNumber,
        order.userId,
        order.checkoutMode,
        order.items,
        order.totalItems,
        order.subtotal,
        order.discountAmount,
        order.estimatedShipping,
        order.taxes,
        order.totalFinal,
        order.promoCode,
        order.status,
        order.createdAt,
        order.storeProfileId,
        order.deliveryAddress,
        order.paymentId,
      );
      this.memoryOrders.unshift(saved);
      return saved;
    }

    try {
      const record = await this.orderModel.create({
        orderNumber: order.orderNumber,
        userId: order.userId,
        storeProfileId: order.storeProfileId,
        deliveryAddress: order.deliveryAddress,
        checkoutMode: order.checkoutMode,
        items: order.items.map((item) => ({
          productId: item.productId,
          name: item.name,
          category: item.category,
          description: item.description,
          imageUrl: item.imageUrl,
          price: item.price,
          quantity: item.quantity,
          selected: item.selected,
          favorite: item.favorite,
        })),
        totalItems: order.totalItems,
        subtotal: order.subtotal,
        discountAmount: order.discountAmount,
        estimatedShipping: order.estimatedShipping,
        taxes: order.taxes,
        totalFinal: order.totalFinal,
        promoCode: order.promoCode,
        status: order.status,
        paymentId: order.paymentId,
      });

      return this.toEntity(record);
    } catch {
      const saved = new OrderEntity(
        order.id ?? `mem-ord-${Date.now()}`,
        order.orderNumber,
        order.userId,
        order.checkoutMode,
        order.items,
        order.totalItems,
        order.subtotal,
        order.discountAmount,
        order.estimatedShipping,
        order.taxes,
        order.totalFinal,
        order.promoCode,
        order.status,
        order.createdAt,
        order.storeProfileId,
        order.deliveryAddress,
        order.paymentId,
      );
      this.memoryOrders.unshift(saved);
      return saved;
    }
  }

  async findByUserId(userId: string): Promise<OrderEntity[]> {
    if (!this.isMongoConnected()) {
      return this.memoryOrders.filter((o) => o.userId === userId);
    }

    try {
      const records = await this.orderModel
        .find({ userId })
        .sort({ createdAt: -1 })
        .exec();
      return records.map((record) => this.toEntity(record));
    } catch {
      return this.memoryOrders.filter((o) => o.userId === userId);
    }
  }

  async findById(id: string): Promise<OrderEntity | null> {
    if (!this.isMongoConnected()) {
      return this.memoryOrders.find((o) => o.id === id) ?? null;
    }

    if (!Types.ObjectId.isValid(id)) {
      return this.memoryOrders.find((o) => o.id === id) ?? null;
    }
    try {
      const record = await this.orderModel.findById(id).exec();
      return record ? this.toEntity(record) : null;
    } catch {
      return this.memoryOrders.find((o) => o.id === id) ?? null;
    }
  }

  async updateStatus(
    id: string,
    status: OrderStatus,
  ): Promise<OrderEntity | null> {
    if (!this.isMongoConnected() || !Types.ObjectId.isValid(id)) {
      const index = this.memoryOrders.findIndex((o) => o.id === id);
      if (index === -1) return null;
      const updated = this.memoryOrders[index].withStatus(status);
      this.memoryOrders[index] = updated;
      return updated;
    }

    try {
      const record = await this.orderModel
        .findByIdAndUpdate(
          id,
          { $set: { status } },
          { returnDocument: 'after', runValidators: true },
        )
        .exec();
      return record ? this.toEntity(record) : null;
    } catch {
      const index = this.memoryOrders.findIndex((o) => o.id === id);
      if (index === -1) return null;
      const updated = this.memoryOrders[index].withStatus(status);
      this.memoryOrders[index] = updated;
      return updated;
    }
  }

  async markPaidById(
    id: string,
    paymentId: string,
  ): Promise<OrderEntity | null> {
    if (!this.isMongoConnected()) {
      const index = this.memoryOrders.findIndex((order) => order.id === id);
      if (index < 0) return null;
      const existing = this.memoryOrders[index];
      if (existing.status === 'PAID') {
        return existing.paymentId === paymentId ? existing : null;
      }
      if (existing.status !== 'PENDING_PAYMENT') return null;
      const updated = existing.markPaid(paymentId);
      this.memoryOrders[index] = updated;
      return updated;
    }

    if (!Types.ObjectId.isValid(id)) return null;
    const updated = await this.orderModel
      .findOneAndUpdate(
        { _id: id, status: 'PENDING_PAYMENT' },
        { $set: { status: 'PAID', paymentId } },
        { returnDocument: 'after' },
      )
      .exec();
    if (updated) return this.toEntity(updated);

    const existing = await this.orderModel.findById(id).exec();
    if (existing?.status === 'PAID' && existing.paymentId === paymentId) {
      return this.toEntity(existing);
    }
    return null;
  }

  async updateOrder(order: OrderEntity): Promise<OrderEntity | null> {
    if (!order.id) return null;

    if (!this.isMongoConnected() || !Types.ObjectId.isValid(order.id)) {
      const index = this.memoryOrders.findIndex((o) => o.id === order.id);
      if (index === -1) return null;
      this.memoryOrders[index] = order;
      return order;
    }

    try {
      const record = await this.orderModel
        .findByIdAndUpdate(
          order.id,
          {
            $set: {
              deliveryAddress: order.deliveryAddress,
              items: order.items.map((item) => ({
                productId: item.productId,
                name: item.name,
                category: item.category,
                description: item.description,
                imageUrl: item.imageUrl,
                price: item.price,
                quantity: item.quantity,
                selected: item.selected,
                favorite: item.favorite,
              })),
              totalItems: order.totalItems,
              subtotal: order.subtotal,
              discountAmount: order.discountAmount,
              estimatedShipping: order.estimatedShipping,
              taxes: order.taxes,
              totalFinal: order.totalFinal,
              status: order.status,
            },
          },
          { returnDocument: 'after', runValidators: true },
        )
        .exec();
      return record ? this.toEntity(record) : null;
    } catch {
      const index = this.memoryOrders.findIndex((o) => o.id === order.id);
      if (index === -1) return null;
      this.memoryOrders[index] = order;
      return order;
    }
  }

  private toEntity(record: HydratedDocument<OrderMongoDocument>): OrderEntity {
    const items = (record.items ?? []).map(
      (item) =>
        new CartItemEntity(
          item.productId,
          item.name,
          item.category,
          item.description ?? '',
          item.imageUrl ?? '',
          item.price,
          item.quantity,
          item.selected ?? true,
          item.favorite ?? false,
        ),
    );

    return new OrderEntity(
      String(record._id),
      record.orderNumber,
      record.userId,
      record.checkoutMode,
      items,
      record.totalItems,
      record.subtotal,
      record.discountAmount,
      record.estimatedShipping,
      record.taxes,
      record.totalFinal,
      record.promoCode ?? null,
      record.status,
      record.createdAt ?? new Date(),
      record.storeProfileId ?? 'default-store',
      record.deliveryAddress ?? '',
      record.paymentId ?? null,
    );
  }
}
