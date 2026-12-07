import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

@Injectable()
export class InternalServiceGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const configuredSecret = process.env.JWT_SECRET;
    const providedSecret = request.headers['x-internal-service-token'];

    if (!configuredSecret) {
      throw new Error('JWT_SECRET debe configurarse en el servicio de pedidos');
    }
    if (typeof providedSecret !== 'string') {
      throw new UnauthorizedException('Servicio interno no autorizado');
    }

    const expected = Buffer.from(configuredSecret);
    const actual = Buffer.from(providedSecret);
    if (
      expected.length !== actual.length ||
      !timingSafeEqual(expected, actual)
    ) {
      throw new UnauthorizedException('Servicio interno no autorizado');
    }
    return true;
  }
}
