import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { MongooseModule } from '@nestjs/mongoose';
import { ListPaymentsUseCase } from './application/list-payments.use-case.js';
import { ConfirmCampusCashPaymentUseCase } from './application/confirm-campus-cash-payment.use-case.js';
import { ProcessPaymentUseCase } from './application/process-payment.use-case.js';
import {
  PAYMENT_ORDER_CLIENT,
  PAYMENT_PROVIDER,
  PAYMENT_REPOSITORY,
  type PaymentOrderClient,
  type PaymentProvider,
  type PaymentRepository,
} from './domain/payment.ports.js';
import { OrdersHttpAdapter } from './infrastructure/adapters/orders-http.adapter.js';
import { PaymentMongoRepository } from './infrastructure/adapters/payment-mongo.repository.js';
import { SandboxPaymentProvider } from './infrastructure/adapters/sandbox-payment.provider.js';
import { PaymentsAuthGuard } from './infrastructure/http/payments-auth.guard.js';
import { PaymentsController } from './infrastructure/http/payments.controller.js';
import {
  PaymentMongoDocument,
  PaymentMongoSchema,
} from './infrastructure/persistence/payment-mongo.schema.js';

@Module({
  imports: [
    HttpModule,
    MongooseModule.forFeature([
      { name: PaymentMongoDocument.name, schema: PaymentMongoSchema },
    ]),
  ],
  controllers: [PaymentsController],
  providers: [
    PaymentsAuthGuard,
    PaymentMongoRepository,
    OrdersHttpAdapter,
    SandboxPaymentProvider,
    { provide: PAYMENT_REPOSITORY, useExisting: PaymentMongoRepository },
    { provide: PAYMENT_ORDER_CLIENT, useExisting: OrdersHttpAdapter },
    { provide: PAYMENT_PROVIDER, useExisting: SandboxPaymentProvider },
    {
      provide: ProcessPaymentUseCase,
      useFactory: (
        repository: PaymentRepository,
        orderClient: PaymentOrderClient,
        provider: PaymentProvider,
      ) => new ProcessPaymentUseCase(repository, orderClient, provider),
      inject: [PAYMENT_REPOSITORY, PAYMENT_ORDER_CLIENT, PAYMENT_PROVIDER],
    },
    {
      provide: ListPaymentsUseCase,
      useFactory: (repository: PaymentRepository) =>
        new ListPaymentsUseCase(repository),
      inject: [PAYMENT_REPOSITORY],
    },
    {
      provide: ConfirmCampusCashPaymentUseCase,
      useFactory: (
        repository: PaymentRepository,
        orderClient: PaymentOrderClient,
      ) => new ConfirmCampusCashPaymentUseCase(repository, orderClient),
      inject: [PAYMENT_REPOSITORY, PAYMENT_ORDER_CLIENT],
    },
  ],
})
export class PaymentsModule {}
