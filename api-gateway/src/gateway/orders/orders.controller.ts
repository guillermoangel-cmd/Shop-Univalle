import {
  Body,
  BadRequestException,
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
 * CONTROLADOR ORQUESTADOR DE PEDIDOS Y CARRITO EN EL API GATEWAY (ruta base: /api)
 * Este es el archivo más importante de la arquitectura porque UNE LOS 3 MICROSERVICIOS:
 *   1. Consulta productos e inventario real en catalog-service.
 *   2. Consulta tiendas y direcciones de entrega en user-service.
 *   3. Guarda carrito y órdenes en orders-service.
 *   4. Aplica el patrón Saga: reserva stock al comprar y lo devuelve si falla o se cancela.
 */
@Controller('api')
export class OrdersController {
  private readonly ordersServiceUrl: string;
  private readonly userServiceUrl: string;
  private readonly catalogServiceUrl: string;

  constructor(
    private readonly http: HttpService,
    private readonly config: ConfigService,
  ) {
    // URLs internas de los 3 microservicios (vienen de .env / Docker Compose)
    this.ordersServiceUrl =
      this.config.get<string>('ORDERS_SERVICE_URL') ?? 'http://localhost:3004';
    this.userServiceUrl =
      this.config.get<string>('USER_SERVICE_URL') ?? 'http://localhost:3003';
    this.catalogServiceUrl =
      this.config.get<string>('CATALOG_SERVICE_URL') ?? 'http://localhost:3002';
  }

  // Función para consultar el carrito actual del usuario (resuelve costo de envío y pide el carrito a orders-service)
  @Get('cart')
  async getCart(
    @Query('userId') userId = 'default-user',
    @Query('storeProfileId') storeProfileId = 'default-store',
    @Query('shippingCost') shippingCost = '8000',
    @Headers('authorization') authorization?: string,
  ) {
    try {
      const profile = await this.getStoreProfile(storeProfileId);
      const parsedShipping = Number(shippingCost);
      const effectiveShipping =
        Number.isFinite(parsedShipping) && parsedShipping >= 0
          ? Math.round(parsedShipping)
          : profile.shippingCost;
      const response = await firstValueFrom(
        this.http.get(`${this.ordersServiceUrl}/cart`, {
          params: {
            userId,
            storeProfileId: profile.id,
            shippingCost: effectiveShipping,
          },
          headers: authorization ? { authorization } : undefined,
        }),
      );
      return response.data;
    } catch (error) {
      this.rethrowError(error);
    }
  }

  // Función para AGREGAR un producto al carrito coordinando los 3 microservicios:
  // 1) Verifica tienda en user-service.
  // 2) Consulta precio y stock real en catalog-service (para que nadie falsifique el precio).
  // 3) Comprueba que (lo que ya tiene en el carrito + lo nuevo) no supere el stock disponible.
  // 4) Envía el producto validado a orders-service.
  @Post('cart/items')
  async addCartItem(
    @Body() body: unknown,
    @Headers('authorization') authorization?: string,
  ) {
    try {
      const input = this.asRecord(body);
      const profile = await this.getStoreProfile(this.readString(input.storeProfileId, 'storeProfileId'));
      const item = await this.getProductForStore(input.item, profile.id);
      const customShipping = Number(input.shippingCost);
      const effectiveShipping =
        Number.isFinite(customShipping) && customShipping >= 0
          ? Math.round(customShipping)
          : profile.shippingCost;

      // Valida la cantidad acumulada en el carrito contra el stock real de catalog-service
      const userId =
        typeof input.userId === 'string' && input.userId.trim()
          ? input.userId.trim()
          : 'default-user';
      const existingQty = await this.getExistingCartQuantity(
        userId,
        profile.id,
        item.productId,
        effectiveShipping,
        authorization,
      );
      if (existingQty + item.quantity > item.availableStock) {
        throw new BadRequestException(
          `Solo hay ${item.availableStock} unidad(es) disponible(s) de "${item.name}" en inventario (ya tienes ${existingQty} en tu carrito).`,
        );
      }

      const { availableStock: _stock, ...cleanItem } = item;
      const response = await firstValueFrom(
        this.http.post(`${this.ordersServiceUrl}/cart/items`, {
          ...input,
          item: cleanItem,
          storeProfileId: profile.id,
          shippingCost: effectiveShipping,
        }, {
          headers: authorization ? { authorization } : undefined,
        }),
      );
      return response.data;
    } catch (error) {
      this.rethrowError(error);
    }
  }

  // Función para EDITAR un producto dentro del carrito (cantidad, seleccionado o favorito).
  // Si el usuario aumenta la cantidad (+), vuelve a consultar catalog-service para respetar el límite de stock.
  @Patch('cart/items/:productId')
  async updateCartItem(
    @Param('productId') productId: string,
    @Body() body: unknown,
    @Headers('authorization') authorization?: string,
  ) {
    try {
      const input = this.asRecord(body);
      const profileId = this.readString(input.storeProfileId, 'storeProfileId');
      const profile = await this.getStoreProfile(profileId);
      const customShipping = Number(input.shippingCost);
      const effectiveShipping =
        Number.isFinite(customShipping) && customShipping >= 0
          ? Math.round(customShipping)
          : profile.shippingCost;

      // Control de stock en vivo: evita que en el carrito pongan más unidades de las que existen
      if (input.quantity !== undefined) {
        const requestedQty = Number(input.quantity);
        if (!Number.isSafeInteger(requestedQty) || requestedQty < 1) {
          throw new BadRequestException('La cantidad debe ser un entero mayor o igual a 1');
        }
        const liveProduct = await this.fetchCatalogProduct(productId);
        if (liveProduct && requestedQty > liveProduct.stock) {
          throw new BadRequestException(
            `No puedes agregar más unidades: solo hay ${liveProduct.stock} disponible(s) de "${liveProduct.name}" en inventario.`,
          );
        }
      }

      const response = await firstValueFrom(
        this.http.patch(
          `${this.ordersServiceUrl}/cart/items/${encodeURIComponent(productId)}`,
          {
            ...input,
            storeProfileId: profile.id,
            shippingCost: effectiveShipping,
          },
          { headers: authorization ? { authorization } : undefined },
        ),
      );
      return response.data;
    } catch (error) {
      this.rethrowError(error);
    }
  }

  // Función para eliminar un producto específico del carrito
  @Delete('cart/items/:productId')
  async removeCartItem(
    @Param('productId') productId: string,
    @Query('userId') userId = 'default-user',
    @Query('storeProfileId') storeProfileId = 'default-store',
    @Query('shippingCost') shippingCost = '8000',
    @Headers('authorization') authorization?: string,
  ) {
    try {
      const response = await firstValueFrom(
        this.http.delete(
          `${this.ordersServiceUrl}/cart/items/${encodeURIComponent(productId)}`,
          {
            params: { userId, storeProfileId, shippingCost },
            headers: authorization ? { authorization } : undefined,
          },
        ),
      );
      return response.data;
    } catch (error) {
      this.rethrowError(error);
    }
  }

  // Función para vaciar por completo el carrito del usuario
  @Delete('cart')
  async clearCart(
    @Query('userId') userId = 'default-user',
    @Query('storeProfileId') storeProfileId = 'default-store',
    @Query('shippingCost') shippingCost = '8000',
    @Headers('authorization') authorization?: string,
  ) {
    try {
      const response = await firstValueFrom(
        this.http.delete(`${this.ordersServiceUrl}/cart`, {
          params: { userId, storeProfileId, shippingCost },
          headers: authorization ? { authorization } : undefined,
        }),
      );
      return response.data;
    } catch (error) {
      this.rethrowError(error);
    }
  }

  // Función para aplicar un cupón de descuento (ej. UNIVALLE10 o UV2026) en orders-service
  @Post('cart/promo')
  async applyPromo(
    @Body() body: unknown,
    @Headers('authorization') authorization?: string,
  ) {
    try {
      const input = this.asRecord(body);
      const profile = await this.getStoreProfile(
        this.readString(input.storeProfileId, 'storeProfileId'),
      );
      const customShipping = Number(input.shippingCost);
      const effectiveShipping =
        Number.isFinite(customShipping) && customShipping >= 0
          ? Math.round(customShipping)
          : profile.shippingCost;
      const response = await firstValueFrom(
        this.http.post(`${this.ordersServiceUrl}/cart/promo`, {
          ...input,
          storeProfileId: profile.id,
          shippingCost: effectiveShipping,
        }, {
          headers: authorization ? { authorization } : undefined,
        }),
      );
      return response.data;
    } catch (error) {
      this.rethrowError(error);
    }
  }

  // Función estrella de ORQUESTACIÓN (Patrón SAGA) para confirmar un pedido (Checkout):
  // Paso 1: Si no llegó dirección, la busca en user-service (dirección seleccionada del usuario).
  // Paso 2: Lee qué productos del carrito están marcados para comprar en orders-service.
  // Paso 3: Reserva/descuenta el stock en catalog-service producto por producto.
  // Paso 4: Crea la orden en orders-service (estado PENDING_PAYMENT).
  // Compensación (Plan B): Si falla el paso 3 o 4, devuelve automáticamente el stock apartado.
  @Post('orders/checkout')
  async checkout(
    @Body() body: unknown,
    @Headers('authorization') authorization?: string,
  ) {
    try {
      const input = this.asRecord(body);
      const profile = await this.getStoreProfile(
        this.readString(input.storeProfileId, 'storeProfileId'),
      );
      const customShipping = Number(input.shippingCost);
      const effectiveShipping =
        Number.isFinite(customShipping) && customShipping >= 0
          ? Math.round(customShipping)
          : profile.shippingCost;
      let deliveryAddress =
        typeof input.deliveryAddress === 'string' && input.deliveryAddress.trim()
          ? input.deliveryAddress.trim()
          : '';
      // Si el cliente no mandó la dirección escrita, la consultamos directo a user-service
      if (!deliveryAddress) {
        const authResponse = await firstValueFrom(
          this.http.get(`${this.userServiceUrl}/users/me`, {
            headers: authorization ? { authorization } : undefined,
          }),
        );
        const user = this.asRecord(authResponse.data);
        const addressList = Array.isArray(user.addresses) ? user.addresses : [];
        const address = addressList
          .map((item) => this.asRecord(item))
          .find((item) => item.id === user.selectedAddressId);
        if (!address || typeof address.address !== 'string') {
          throw new BadRequestException('Agrega y selecciona una dirección de entrega antes de pagar');
        }
        deliveryAddress = [
          address.label,
          address.address,
          address.details,
        ].filter((part) => typeof part === 'string' && part).join(' · ');
      }
      const userId =
        typeof input.userId === 'string' && input.userId.trim()
          ? input.userId.trim()
          : 'default-user';

      // Saga Paso 1: Obtener los ítems seleccionados del carrito antes de descontar inventario
      const selectedItems = await this.getSelectedCartItems(
        userId,
        profile.id,
        effectiveShipping,
        authorization,
      );
      if (selectedItems.length === 0) {
        throw new BadRequestException(
          'Debes seleccionar al menos un producto para procesar el pedido',
        );
      }

      // Lista donde anotamos qué productos ya descontamos, por si toca revertir (rollback)
      const reservedItems: Array<{ productId: string; quantity: number }> = [];
      try {
        // Descuenta el stock de cada producto de forma atómica en catalog-service
        for (const item of selectedItems) {
          await this.adjustCatalogStock(
            item.productId,
            -item.quantity,
            authorization,
          );
          reservedItems.push({
            productId: item.productId,
            quantity: item.quantity,
          });
        }

        // Saga Paso 2: Confirmar y guardar la orden en orders-service (PENDING_PAYMENT)
        const response = await firstValueFrom(
          this.http.post(
            `${this.ordersServiceUrl}/orders/checkout`,
            {
              ...input,
              storeProfileId: profile.id,
              shippingCost: effectiveShipping,
              deliveryAddress,
            },
            {
              headers: authorization ? { authorization } : undefined,
            },
          ),
        );
        return response.data;
      } catch (sagaError) {
        // Compensación Saga: si algo salió mal a mitad de camino, devuelve las unidades a catalog-service
        if (reservedItems.length > 0) {
          await this.compensateCatalogStock(reservedItems, authorization);
        }
        throw sagaError;
      }
    } catch (error) {
      this.rethrowError(error);
    }
  }

  // Función para listar el historial de pedidos del usuario
  @Get('orders')
  async listOrders(
    @Query('userId') userId = 'default-user',
    @Headers('authorization') authorization?: string,
  ) {
    try {
      const response = await firstValueFrom(
        this.http.get(`${this.ordersServiceUrl}/orders`, {
          params: { userId },
          headers: authorization ? { authorization } : undefined,
        }),
      );
      return response.data;
    } catch (error) {
      this.rethrowError(error);
    }
  }

  // Función para consultar el detalle de un pedido específico por su ID
  @Get('orders/:id')
  async getOrder(
    @Param('id') id: string,
    @Headers('authorization') authorization?: string,
  ) {
    try {
      const response = await firstValueFrom(
        this.http.get(`${this.ordersServiceUrl}/orders/${encodeURIComponent(id)}`, {
          headers: authorization ? { authorization } : undefined,
        }),
      );
      return response.data;
    } catch (error) {
      this.rethrowError(error);
    }
  }

  // Función para editar un pedido antes de que salga a envío (cambiar dirección o quitar productos).
  // Si se quitan productos del pedido, devuelve automáticamente esas unidades al inventario de catalog-service.
  @Patch('orders/:id')
  async updateOrder(
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('authorization') authorization?: string,
  ) {
    try {
      const response = await firstValueFrom(
        this.http.patch(
          `${this.ordersServiceUrl}/orders/${encodeURIComponent(id)}`,
          body,
          { headers: authorization ? { authorization } : undefined },
        ),
      );
      const payload = this.asRecord(response.data);
      const order =
        payload.order && typeof payload.order === 'object'
          ? this.asRecord(payload.order)
          : payload;
      const rawRemoved = Array.isArray(payload.removedItems)
        ? payload.removedItems
        : [];
      const itemsToRestore = rawRemoved
        .map((entry) => this.asRecord(entry))
        .filter(
          (entry) =>
            typeof entry.productId === 'string' &&
            typeof entry.quantity === 'number' &&
            entry.quantity > 0,
        )
        .map((entry) => ({
          productId: entry.productId as string,
          quantity: entry.quantity as number,
        }));
      if (itemsToRestore.length > 0) {
        await this.compensateCatalogStock(itemsToRestore, authorization);
      }
      return order;
    } catch (error) {
      this.rethrowError(error);
    }
  }

  // Función para cambiar el estado de una orden (PAID, PREPARING, SHIPPING, OUT_FOR_DELIVERY, DELIVERED o CANCELLED).
  // Si pasa a CANCELLED antes del envío, devuelve automáticamente el stock reservado a catalog-service.
  @Patch('orders/:id/status')
  async updateOrderStatus(
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('authorization') authorization?: string,
  ) {
    try {
      const response = await firstValueFrom(
        this.http.patch(
          `${this.ordersServiceUrl}/orders/${encodeURIComponent(id)}/status`,
          body,
          { headers: authorization ? { authorization } : undefined },
        ),
      );
      const payload = this.asRecord(response.data);
      const order =
        payload.order && typeof payload.order === 'object'
          ? this.asRecord(payload.order)
          : payload;
      const previousStatus =
        typeof payload.previousStatus === 'string'
          ? payload.previousStatus
          : undefined;

      // Compensación Saga: solo restaura el stock si la orden acaba de pasar a CANCELLED (idempotente)
      if (order.status === 'CANCELLED' && previousStatus !== 'CANCELLED') {
        const rawItems = Array.isArray(order.items) ? order.items : [];
        const itemsToRestore = rawItems
          .map((entry) => this.asRecord(entry))
          .filter(
            (entry) =>
              typeof entry.productId === 'string' &&
              typeof entry.quantity === 'number' &&
              entry.quantity > 0,
          )
          .map((entry) => ({
            productId: entry.productId as string,
            quantity: entry.quantity as number,
          }));
        if (itemsToRestore.length > 0) {
          await this.compensateCatalogStock(itemsToRestore, authorization);
        }
      }

      return order;
    } catch (error) {
      this.rethrowError(error);
    }
  }

  // Función auxiliar: traduce los errores que devuelven los microservicios sin ocultarlos
  private rethrowError(error: unknown): never {
    if (error instanceof HttpException) {
      throw error;
    }
    if (
      typeof error === 'object' &&
      error !== null &&
      'response' in error &&
      error.response &&
      typeof error.response === 'object' &&
      'status' in error.response &&
      'data' in error.response
    ) {
      throw new HttpException(
        error.response.data as Record<string, unknown> | string,
        error.response.status as number,
      );
    }
    throw new HttpException(
      'Error al comunicarse con el servicio de pedidos (orders-service)',
      HttpStatus.BAD_GATEWAY,
    );
  }

  // Función auxiliar: valida que el cuerpo recibido sea un objeto JSON válido
  private asRecord(value: unknown): Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new BadRequestException('Los datos de la solicitud no son válidos');
    }
    return value as Record<string, unknown>;
  }

  // Función auxiliar: valida que un campo de texto obligatorio no venga vacío
  private readString(value: unknown, field: string): string {
    if (typeof value !== 'string' || !value.trim()) {
      throw new BadRequestException(`El campo ${field} es obligatorio`);
    }
    return value.trim();
  }

  // Función auxiliar: consulta en user-service el perfil de la tienda y su tarifa base de envío
  private async getStoreProfile(profileId: string): Promise<{
    id: string;
    shippingCost: number;
  }> {
    if (!profileId || profileId === 'default-store') {
      return { id: 'default-store', shippingCost: 8000 };
    }
    try {
      const response = await firstValueFrom(
        this.http.get(
          `${this.userServiceUrl}/profiles/${encodeURIComponent(profileId)}`,
        ),
      );
      const profile = this.asRecord(response.data);
      const resolvedId =
        typeof profile.id === 'string' && profile.id.trim()
          ? profile.id.trim()
          : profileId;
      const shippingCost =
        typeof profile.shippingCost === 'number' &&
        Number.isSafeInteger(profile.shippingCost) &&
        profile.shippingCost >= 0
          ? profile.shippingCost
          : 8000;
      return { id: resolvedId, shippingCost };
    } catch {
      return { id: profileId, shippingCost: 8000 };
    }
  }

  // Función auxiliar: consulta el producto real en catalog-service para obtener su precio y stock oficial
  private async getProductForStore(itemValue: unknown, profileId: string) {
    const item = this.asRecord(itemValue);
    const productId = this.readString(item.productId, 'productId');
    try {
      const response = await firstValueFrom(
        this.http.get(
          `${this.catalogServiceUrl}/products/${encodeURIComponent(productId)}`,
        ),
      );
      const product = this.asRecord(response.data);
      const quantity = item.quantity ?? 1;
      const matchesStore =
        profileId === 'default-store' ||
        !product.profileId ||
        product.profileId === profileId;
      if (
        !matchesStore ||
        typeof product.price !== 'number' ||
        typeof product.stock !== 'number' ||
        typeof quantity !== 'number' ||
        !Number.isSafeInteger(quantity) ||
        quantity < 1 ||
        quantity > product.stock
      ) {
        throw new BadRequestException('El producto no pertenece a esta tienda o no tiene existencias suficientes');
      }
      const requestedDescription =
        typeof item.description === 'string' && item.description.trim()
          ? item.description.trim()
          : typeof product.description === 'string'
            ? product.description
            : '';
      return {
        productId,
        name: this.readString(product.name, 'name'),
        category: this.readString(product.category, 'category'),
        description: requestedDescription,
        imageUrl: typeof product.imageUrl === 'string' ? product.imageUrl : '',
        price: product.price,
        quantity,
        availableStock: product.stock,
      };
    } catch (error) {
      this.rethrowError(error);
    }
  }

  // Función auxiliar: trae el nombre y stock actual de un producto desde catalog-service
  private async fetchCatalogProduct(
    productId: string,
  ): Promise<{ name: string; stock: number } | null> {
    try {
      const response = await firstValueFrom(
        this.http.get(
          `${this.catalogServiceUrl}/products/${encodeURIComponent(productId)}`,
        ),
      );
      const product = this.asRecord(response.data);
      if (typeof product.stock === 'number' && typeof product.name === 'string') {
        return { name: product.name, stock: product.stock };
      }
      return null;
    } catch {
      return null;
    }
  }

  // Función auxiliar: revisa cuántas unidades de un producto ya tiene el usuario en su carrito
  private async getExistingCartQuantity(
    userId: string,
    storeProfileId: string,
    productId: string,
    shippingCost: number,
    authorization?: string,
  ): Promise<number> {
    try {
      const response = await firstValueFrom(
        this.http.get(`${this.ordersServiceUrl}/cart`, {
          params: { userId, storeProfileId, shippingCost },
          headers: authorization ? { authorization } : undefined,
        }),
      );
      const cartData = this.asRecord(response.data);
      const items = Array.isArray(cartData.items) ? cartData.items : [];
      const found = items
        .map((entry) => this.asRecord(entry))
        .find((entry) => entry.productId === productId);
      return found && typeof found.quantity === 'number' ? found.quantity : 0;
    } catch {
      return 0;
    }
  }

  // Función auxiliar: obtiene la lista de productos marcados con check (seleccionados) en el carrito
  private async getSelectedCartItems(
    userId: string,
    storeProfileId: string,
    shippingCost: number,
    authorization?: string,
  ): Promise<Array<{ productId: string; quantity: number }>> {
    const response = await firstValueFrom(
      this.http.get(`${this.ordersServiceUrl}/cart`, {
        params: { userId, storeProfileId, shippingCost },
        headers: authorization ? { authorization } : undefined,
      }),
    );
    const cartData = this.asRecord(response.data);
    const items = Array.isArray(cartData.items) ? cartData.items : [];
    return items
      .map((entry) => this.asRecord(entry))
      .filter(
        (entry) =>
          entry.selected !== false &&
          typeof entry.productId === 'string' &&
          typeof entry.quantity === 'number' &&
          entry.quantity > 0,
      )
      .map((entry) => ({
        productId: entry.productId as string,
        quantity: entry.quantity as number,
      }));
  }

  // Función auxiliar: llama a catalog-service para restar (-N) o sumar (+N) unidades al inventario
  private async adjustCatalogStock(
    productId: string,
    delta: number,
    authorization?: string,
  ): Promise<void> {
    await firstValueFrom(
      this.http.patch(
        `${this.catalogServiceUrl}/products/${encodeURIComponent(productId)}/stock`,
        { delta },
        { headers: authorization ? { authorization } : undefined },
      ),
    );
  }

  // Función de compensación (rollback): devuelve a catalog-service las unidades reservadas si algo falla o se cancela
  private async compensateCatalogStock(
    items: Array<{ productId: string; quantity: number }>,
    authorization?: string,
  ): Promise<void> {
    await Promise.allSettled(
      items.map((item) =>
        this.adjustCatalogStock(item.productId, item.quantity, authorization),
      ),
    );
  }
}
