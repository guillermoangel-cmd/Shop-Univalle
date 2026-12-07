import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';

// Controlador base de verificación rápida del API Gateway (ruta GET /).
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  // Función de prueba para comprobar que el servidor está encendido y respondiendo.
  @Get()
  getHello(): string {
    return this.appService.getHello();
  }
}
