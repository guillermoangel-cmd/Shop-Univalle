# ==============================================================================
# DOCKERFILE - MICROSERVICIO DE PEDIDOS (Multi-stage Build)
# Compila el servicio de carrito/órdenes y genera una imagen liviana de producción.
# ==============================================================================

# --- ETAPA 1: COMPILACIÓN ---
FROM node:22-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

# --- ETAPA 2: EJECUCIÓN EN PRODUCCIÓN ---
FROM node:22-alpine AS production

WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=builder /app/dist ./dist

# Puerto interno dentro de la red de Docker (solo lo consume api-gateway)
EXPOSE 3000
CMD ["node", "dist/main.js"]
