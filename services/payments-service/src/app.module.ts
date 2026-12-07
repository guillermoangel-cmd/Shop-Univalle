import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HttpModule } from '@nestjs/axios';
import { MongooseModule } from '@nestjs/mongoose';
import { AppController } from './app.controller.js';
import { PaymentsModule } from './payments/payments.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['../../.env', '.env'],
    }),
    HttpModule,
    MongooseModule.forRoot(
      process.env.MONGODB_URI ??
        'mongodb://127.0.0.1:27017/univalle_payments',
      {
        lazyConnection: true,
        serverSelectionTimeoutMS: 2500,
        connectionFactory: (connection) => {
          connection.on('error', () => undefined);
          return connection;
        },
      },
    ),
    PaymentsModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
