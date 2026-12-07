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
 * VENTANILLA DE CATEGORÍAS EN EL API GATEWAY (ruta base: /api/categories)
 * Reenvía las consultas y gestiones de categorías hacia catalog-service.
 */
@Controller('api/categories')
export class CategoriesController {
	private readonly catalogUrl: string;

	constructor(
		private readonly http: HttpService,
		private readonly config: ConfigService,
	) {
		// Dirección del microservicio de catálogo
		this.catalogUrl =
			this.config.get<string>('CATALOG_SERVICE_URL') ?? 'http://localhost:3002';
	}

	// Función para obtener las categorías activas disponibles en el catálogo
	@Get()
	findAll(@Query('profileId') profileId?: string) {
		const query = profileId ? `?profileId=${encodeURIComponent(profileId)}` : '';
		return this.forward('get', `/categories${query}`);
	}

	// Función para listar categorías en modo gestión (requiere sesión JWT)
	@Get('manage')
	listForManagement(@Headers('authorization') authorization?: string) {
		return this.forward('get', '/categories/manage', undefined, authorization);
	}

	// Función solo para administradores: ver todas las categorías en moderación
	@Get('moderation')
	listForModeration(@Headers('authorization') authorization?: string) {
		return this.forward('get', '/categories/moderation', undefined, authorization);
	}

	// Función para crear una categoría en catalog-service
	@Post()
	create(@Body() input: unknown, @Headers('authorization') authorization?: string) {
		return this.forward('post', '/categories', input, authorization);
	}

	// Función para actualizar nombre o descripción de una categoría por su ID
	@Patch(':id')
	update(
		@Param('id') id: string,
		@Body() input: unknown,
		@Headers('authorization') authorization?: string,
	) {
		return this.forward('patch', `/categories/${encodeURIComponent(id)}`, input, authorization);
	}

	// Función para reactivar una categoría desactivada
	@Patch(':id/activate')
	activate(@Param('id') id: string, @Headers('authorization') authorization?: string) {
		return this.forward('patch', `/categories/${encodeURIComponent(id)}/activate`, undefined, authorization);
	}

	// Función para desactivar una categoría
	@Delete(':id')
	deactivate(@Param('id') id: string, @Headers('authorization') authorization?: string) {
		return this.forward('delete', `/categories/${encodeURIComponent(id)}`, undefined, authorization);
	}

	// Función de moderación: un administrador desactiva una categoría
	@Delete(':id/moderation')
	removeForModeration(
		@Param('id') id: string,
		@Headers('authorization') authorization?: string,
	) {
		return this.forward(
			'delete',
			`/categories/${encodeURIComponent(id)}/moderation`,
			undefined,
			authorization,
		);
	}

	// Función de moderación: un administrador vuelve a activar una categoría
	@Patch(':id/moderation/activate')
	activateForModeration(
		@Param('id') id: string,
		@Headers('authorization') authorization?: string,
	) {
		return this.forward(
			'patch',
			`/categories/${encodeURIComponent(id)}/moderation/activate`,
			undefined,
			authorization,
		);
	}

	// Función puente (proxy): reenvía la solicitud a catalog-service y traduce errores HTTP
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
