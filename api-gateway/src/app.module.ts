import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HttpModule } from '@nestjs/axios';

import { ProductsModule } from './gateway/products/products.module';
import { UsersModule } from './gateway/users/users.module';
import { OrdersModule } from './gateway/orders/orders.module';
import { CategoriesModule } from './gateway/categories/categories.module';
import { UploadsController } from './gateway/uploads/uploads.controller';
import { RecommendationsModule } from './gateway/recommendations/recommendations.module';
import { SearchModule } from './gateway/search/search.module';
import { PaymentsModule } from './gateway/payments/payments.module';

/**
 * MÓDULO RAÍZ DEL API GATEWAY
 * Aquí se conectan todas las "ventanillas" que atienden al frontend:
 * - ConfigModule: lee el archivo .env (puertos, URLs de microservicios y clave JWT).
 * - HttpModule: permite hacer llamadas HTTP (Axios) a los 3 microservicios internos.
 * - ProductsModule / CategoriesModule: redirigen peticiones al servicio de Catálogo.
 * - UsersModule: redirige peticiones al servicio de Usuarios.
 * - OrdersModule: redirige y coordina carrito, compras y stock con Pedidos + Catálogo + Usuarios.
 * - UploadsController: recibe y entrega las fotos de productos y perfiles.
 */
@Module({
  imports: [
    // Carga variables de entorno desde .env de forma global para todo el Gateway
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['../.env', '.env'],
    }),
    // Cliente HTTP para comunicarse por red REST con los microservicios
    HttpModule,
    // Submódulo que conecta con catalog-service (productos)
    ProductsModule,
    // Submódulo que conecta con user-service (login, perfiles y direcciones)
    UsersModule,
    // Submódulo que coordina orders-service + catalog-service + user-service
    OrdersModule,
    // Submódulo que conecta con catalog-service (categorías)
    CategoriesModule,
    RecommendationsModule,
    SearchModule,
    PaymentsModule,
  ],
  // Controlador directo para subir, mostrar y borrar imágenes en disco
  controllers: [UploadsController],
})
export class AppModule {}
