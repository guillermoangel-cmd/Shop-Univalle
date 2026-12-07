# Payments Service

Servicio NestJS de pagos en modo sandbox para Univalle Shop. No acepta datos de
tarjeta, no contacta una pasarela externa y no realiza cobros reales.

## Flujo y API

- `POST /payments` recibe `{ "orderId": "...", "method": "PSE" }`, un JWT de
  usuario y el encabezado `Idempotency-Key`. El total se obtiene del pedido
  guardado en Orders Service, nunca del cliente.
- `PSE` y `CARD` producen una transacción simulada aprobada y actualizan el
  pedido a `PAID`.
- `CAMPUS_CASH` registra el pago como `PENDING`; el pedido sigue
  `PENDING_PAYMENT` hasta que personal con rol `ADMINISTRATIVO` confirme el
  recaudo con `POST /payments/:paymentId/confirm`.
- `GET /payments` lista las transacciones propias y
  `GET /payments/order/:orderId` consulta el pago de un pedido propio.
- `GET /health` sirve para comprobar que el servicio está activo.
- En el historial, los pedidos `PENDING_PAYMENT` permiten iniciar el pago
  sandbox con PSE o tarjeta; al aprobarse, el pedido cambia a `PAID`.

Los intentos se persisten en la base `univalle_payments`. Las claves de
idempotencia evitan duplicar una solicitud reintentada. No se almacenan PAN,
CVV, fechas de vencimiento ni credenciales bancarias.
Si el comprador inicia PSE o tarjeta para un pedido con contraentrega pendiente,
el intento de contraentrega se marca `SUPERSEDED` antes de iniciar el nuevo pago.

## Ejecución local

```powershell
npm install
npm run start:dev
```

Requiere MongoDB local, `JWT_SECRET`, `ORDERS_SERVICE_URL` y el Orders Service.
El puerto local por defecto es `3007`.