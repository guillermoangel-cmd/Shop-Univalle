import {
	Body,
	Controller,
	Delete,
	Get,
	Headers,
	HttpException,
	HttpStatus,
	Param,
	Patch,
	Post,
	Query,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';

/**
 * VENTANILLA DE PRODUCTOS EN EL API GATEWAY (ruta base: /api/products)
 * Recibe todas las peticiones de productos desde React y las reenvía al
 * microservicio catalog-service.
 */
@Controller('api/products')
export class ProductsController {
	private readonly catalogUrl: string;

	constructor(
		private readonly http: HttpService,
		private readonly config: ConfigService,
	) {
		// Dirección del microservicio de catálogo (en Docker: http://catalog-service:3000, en local: :3002)
		this.catalogUrl =
			this.config.get<string>('CATALOG_SERVICE_URL') ?? 'http://localhost:3002';
	}

	// Función para listar los productos propios del vendedor autenticado (pantalla "Mis Productos")
	@Get('manage')
	listForManagement(
		@Query('profileId') profileId?: string,
		@Headers('authorization') authorization?: string,
	) {
		const query = profileId ? `?profileId=${encodeURIComponent(profileId)}` : '';
		return this.forward('get', `/products/manage${query}`, undefined, authorization);
	}

	// Función solo para administradores: lista todos los productos del sistema para moderarlos
	@Get('moderation')
	listForModeration(@Headers('authorization') authorization?: string) {
		return this.forward('get', '/products/moderation', undefined, authorization);
	}

	// Función pública para listar el catálogo completo o filtrar por una tienda específica
	@Get()
	findAll(@Query('profileId') profileId?: string) {
		const query = profileId ? `?profileId=${encodeURIComponent(profileId)}` : '';
		return this.forward('get', `/products${query}`);
	}

	// Función para verificar cuántos productos usan una misma foto antes de borrarla del disco
	@Get('image-references')
	countImageReferences(
		@Query('imageUrl') imageUrl: string,
		@Headers('authorization') authorization?: string,
	) {
		return this.forward(
			'get',
			`/products/image-references?imageUrl=${encodeURIComponent(imageUrl ?? '')}`,
			undefined,
			authorization,
		);
	}

	// Función para consultar el detalle de un solo producto por su ID
	@Get(':id')
	findOne(@Param('id') id: string) {
		return this.forward('get', `/products/${encodeURIComponent(id)}`);
	}

	// Función para crear y publicar un producto nuevo en el catálogo
	@Post()
	create(@Body() input: unknown, @Headers('authorization') authorization?: string) {
		return this.forward('post', '/products', input, authorization);
	}

	// Función para editar los datos de un producto existente (nombre, precio, stock, foto, etc.)
	@Patch(':id')
	update(
		@Param('id') id: string,
		@Body() input: unknown,
		@Headers('authorization') authorization?: string,
	) {
		return this.forward('patch', `/products/${encodeURIComponent(id)}`, input, authorization);
	}

	// Función para eliminar (desactivar) un producto propio del vendedor
	@Delete(':id')
	remove(
		@Param('id') id: string,
		@Headers('authorization') authorization?: string,
	) {
		return this.forward('delete', `/products/${encodeURIComponent(id)}`, undefined, authorization);
	}

	// Función solo para administradores: desactivar un producto desde el panel de moderación
	@Delete(':id/moderation')
	removeForModeration(
		@Param('id') id: string,
		@Headers('authorization') authorization?: string,
	) {
		return this.forward(
			'delete',
			`/products/${encodeURIComponent(id)}/moderation`,
			undefined,
			authorization,
		);
	}

	// Función para restaurar (volver a publicar) un producto que el vendedor había eliminado
	@Patch(':id/restore')
	restore(
		@Param('id') id: string,
		@Headers('authorization') authorization?: string,
	) {
		return this.forward('patch', `/products/${encodeURIComponent(id)}/restore`, undefined, authorization);
	}

	// Función solo para administradores: cambiar estado activo/inactivo de cualquier producto
	@Patch(':id/status')
	setStatus(
		@Param('id') id: string,
		@Body() input: unknown,
		@Headers('authorization') authorization?: string,
	) {
		return this.forward(
			'patch',
			`/products/${encodeURIComponent(id)}/status`,
			input,
			authorization,
		);
	}

	// Función puente (proxy): envía la petición a catalog-service con el JWT y maneja errores
	private async forward(
		method: 'get' | 'post' | 'patch' | 'delete',
		path: string,
		input?: unknown,
		authorization?: string,
	) {
		try {
			const response = await firstValueFrom(this.http.request({
				method,
				url: `${this.catalogUrl}${path}`,
				data: input,
				headers: authorization ? { authorization } : undefined,
			}));
			return response.data;
		} catch (error) {
			if (
				typeof error === 'object' &&
				error !== null &&
				'response' in error &&
				error.response &&
				typeof error.response === 'object' &&
				'status' in error.response &&
				'data' in error.response &&
				typeof error.response.status === 'number'
			) {
				throw new HttpException(
					error.response.data as Record<string, unknown> | string,
					error.response.status,
				);
			}
			throw new HttpException(
				'Error al comunicarse con el servicio de catálogo',
				HttpStatus.BAD_GATEWAY,
			);
		}
	}
}
