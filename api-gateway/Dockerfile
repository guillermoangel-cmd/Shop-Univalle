# ==============================================================================
# DOCKERFILE - API GATEWAY (Construcción en 2 etapas / Multi-stage Build)
# Usamos 2 etapas para que la imagen final sea liviana y no lleve herramientas
# de desarrollo innecesarias a producción.
# ==============================================================================

# --- ETAPA 1: CONSTRUCCIÓN (Compila TypeScript a JavaScript) ---
FROM node:22-alpine AS builder

# Carpeta de trabajo dentro del contenedor
WORKDIR /app

# Copia primero package.json y package-lock.json para aprovechar la caché de Docker
COPY package*.json ./
# Instala todas las dependencias exactas (incluyendo compilador TypeScript)
RUN npm ci

# Copia el código fuente y compila el proyecto NestJS en la carpeta /dist
COPY . .
RUN npm run build

# --- ETAPA 2: PRODUCCIÓN (Solo lo necesario para ejecutar el servidor) ---
FROM node:22-alpine AS production

WORKDIR /app
ENV NODE_ENV=production

# Instala únicamente las dependencias de producción (sin herramientas de testing/dev)
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Trae solo el código ya compilado desde la Etapa 1
COPY --from=builder /app/dist ./dist

# Documenta que este contenedor escucha peticiones en el puerto 3000
EXPOSE 3000

# Comando final que enciende el API Gateway
CMD ["node", "dist/main.js"]
