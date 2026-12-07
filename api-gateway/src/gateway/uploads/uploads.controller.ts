import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  NotFoundException,
  Param,
  Post,
  Res,
  UnauthorizedException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, unlinkSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import type { Response } from 'express';

// Carpeta base donde el API Gateway guarda las fotos (en Docker usa el volumen gateway-uploads)
const UPLOADS_ROOT = resolve(process.cwd(), 'uploads');
// Únicas subcarpetas permitidas para evitar accesos indebidos a otros archivos del servidor
const ALLOWED_FOLDERS = new Set(['products', 'profile']);

// Función auxiliar: crea la carpeta si todavía no existe en el disco
function ensureDir(dir: string) {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

// Función de configuración para Multer: define dónde guardar la foto y le asigna un nombre único
function createDiskStorage(folder: 'products' | 'profile') {
  return diskStorage({
    destination: (
      _req: unknown,
      _file: unknown,
      cb: (error: Error | null, destination: string) => void,
    ) => {
      const target = join(UPLOADS_ROOT, folder);
      ensureDir(target);
      cb(null, target);
    },
    filename: (
      _req: unknown,
      file: { originalname?: string },
      cb: (error: Error | null, filename: string) => void,
    ) => {
      const ext = extname(file.originalname || '').toLowerCase() || '.webp';
      const unique = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
      cb(null, `${unique}${ext}`);
    },
  });
}

// Función filtro de seguridad: rechaza cualquier archivo que NO sea una imagen (ej. .exe o .pdf)
function imageFileFilter(
  _req: unknown,
  file: { mimetype?: string },
  cb: (error: Error | null, acceptFile: boolean) => void,
) {
  if (!file.mimetype || !file.mimetype.startsWith('image/')) {
    cb(new BadRequestException('Solo se permiten archivos de imagen.'), false);
    return;
  }
  cb(null, true);
}

/**
 * CONTROLADOR DE IMÁGENES EN EL API GATEWAY
 * Se encarga de recibir fotos de productos/perfiles (máx. 5 MB), validar que el usuario
 * tenga un JWT válido, guardarlas en disco, servirlas al navegador y borrar fotos viejas.
 */
@Controller()
export class UploadsController {
  constructor(private readonly config: ConfigService) {}

  // Función para subir la foto de un producto (máximo 5 MB) y devolver su URL pública
  @Post('api/uploads/products')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: createDiskStorage('products'),
      fileFilter: imageFileFilter,
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  uploadProductImage(
    @Headers('authorization') authorization: string | undefined,
    @UploadedFile() file?: { filename: string },
  ) {
    this.requireAuth(authorization);
    if (!file) {
      throw new BadRequestException('Debes adjuntar una imagen.');
    }
    return { imageUrl: `/uploads/products/${file.filename}` };
  }

  // Función de compatibilidad (ruta anterior para subir foto de producto)
  @Post('api/uploads/product-image')
  @UseInterceptors(
    FileInterceptor('image', {
      storage: createDiskStorage('products'),
      fileFilter: imageFileFilter,
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  uploadProductImageLegacy(
    @Headers('authorization') authorization: string | undefined,
    @UploadedFile() file?: { filename: string },
  ) {
    this.requireAuth(authorization);
    if (!file) {
      throw new BadRequestException('Debes adjuntar una imagen.');
    }
    return { imageUrl: `/uploads/products/${file.filename}` };
  }

  // Función para subir la foto de perfil de un usuario/tienda
  @Post('api/uploads/profile')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: createDiskStorage('profile'),
      fileFilter: imageFileFilter,
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  uploadProfileImage(
    @Headers('authorization') authorization: string | undefined,
    @UploadedFile() file?: { filename: string },
  ) {
    this.requireAuth(authorization);
    if (!file) {
      throw new BadRequestException('Debes adjuntar una imagen.');
    }
    return { imageUrl: `/uploads/profile/${file.filename}` };
  }

  // Función para borrar del disco una imagen anterior de producto cuando se reemplaza
  @Delete('api/uploads/products/:productId')
  deleteProductImage(
    @Headers('authorization') authorization: string | undefined,
    @Body() body?: { imageUrl?: string },
  ) {
    this.requireAuth(authorization);
    return { deleted: this.tryDeleteImage(body?.imageUrl, 'products') };
  }

  // Función para borrar una foto de producto indicando directamente el nombre del archivo
  @Delete('api/uploads/product-image/:filename')
  deleteProductImageByFilename(
    @Headers('authorization') authorization: string | undefined,
    @Param('filename') filename: string,
  ) {
    this.requireAuth(authorization);
    return {
      deleted: this.tryDeleteImage(`/uploads/products/${filename}`, 'products'),
    };
  }

  // Función para borrar una foto de perfil anterior del disco
  @Delete('api/uploads/profile')
  deleteProfileImage(
    @Headers('authorization') authorization: string | undefined,
    @Body() body?: { imageUrl?: string },
  ) {
    this.requireAuth(authorization);
    return { deleted: this.tryDeleteImage(body?.imageUrl, 'profile') };
  }

  // Función pública que entrega la imagen al navegador cuando React muestra <img src="/uploads/...">
  @Get('uploads/:folder/:filename')
  serveUploadedFile(
    @Param('folder') folder: string,
    @Param('filename') filename: string,
    @Res() res: Response,
  ) {
    if (!ALLOWED_FOLDERS.has(folder)) {
      throw new NotFoundException('Archivo no encontrado');
    }
    // basename() evita ataques donde alguien intenta escribir "../../" para leer archivos del sistema
    const safeName = basename(filename);
    const fullPath = join(UPLOADS_ROOT, folder, safeName);
    if (!existsSync(fullPath)) {
      throw new NotFoundException('Archivo no encontrado');
    }
    return res.sendFile(fullPath);
  }

  // Función de seguridad para VALIDAR EL TOKEN JWT real antes de permitir subir o borrar fotos:
  // 1. Verifica que venga "Bearer <token>".
  // 2. Revisa que el algoritmo sea HS256 y recalcula la firma criptográfica con JWT_SECRET.
  // 3. Confirma que el token no esté vencido (exp) y pertenezca a un usuario real (sub).
  private requireAuth(authorization?: string) {
    if (!authorization || !authorization.startsWith('Bearer ')) {
      throw new UnauthorizedException(
        'Se requiere una sesión válida para gestionar imágenes.',
      );
    }

    const secret =
      this.config.get<string>('JWT_SECRET') ?? process.env.JWT_SECRET;
    if (!secret) {
      throw new Error('JWT_SECRET debe configurarse en el API Gateway');
    }

    const token = authorization.slice(7);
    const [encodedHeader, encodedPayload, signature, extra] = token.split('.');
    if (!encodedHeader || !encodedPayload || !signature || extra !== undefined) {
      throw new UnauthorizedException('Token inválido');
    }

    try {
      const header = JSON.parse(
        Buffer.from(encodedHeader, 'base64url').toString('utf8'),
      ) as { alg?: unknown };
      if (header.alg !== 'HS256') {
        throw new UnauthorizedException('Algoritmo de token no permitido');
      }

      // Firma esperada con nuestra clave secreta, comparada de forma segura (timingSafeEqual)
      const expected = createHmac('sha256', secret)
        .update(`${encodedHeader}.${encodedPayload}`)
        .digest();
      const actual = Buffer.from(signature, 'base64url');
      if (
        actual.length !== expected.length ||
        !timingSafeEqual(actual, expected)
      ) {
        throw new UnauthorizedException('Token inválido');
      }

      const claims = JSON.parse(
        Buffer.from(encodedPayload, 'base64url').toString('utf8'),
      ) as Record<string, unknown>;
      if (
        typeof claims.sub !== 'string' ||
        !claims.sub ||
        typeof claims.exp !== 'number' ||
        claims.exp <= Date.now() / 1000
      ) {
        throw new UnauthorizedException('Token inválido o expirado');
      }
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      throw new UnauthorizedException('Token inválido');
    }
  }

  // Función auxiliar: borra físicamente una imagen si existe dentro de la carpeta permitida
  private tryDeleteImage(
    imageUrl: string | undefined,
    folder: 'products' | 'profile',
  ): boolean {
    if (!imageUrl || !imageUrl.startsWith(`/uploads/${folder}/`)) {
      return false;
    }
    const safeName = basename(imageUrl);
    const fullPath = join(UPLOADS_ROOT, folder, safeName);
    if (!existsSync(fullPath)) {
      return false;
    }
    try {
      unlinkSync(fullPath);
      return true;
    } catch {
      return false;
    }
  }
}
