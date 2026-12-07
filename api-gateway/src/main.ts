import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

// Función principal que enciende el servidor del API Gateway en el puerto 3000.
// Es la única puerta por donde entran las peticiones del frontend hacia el backend.
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
