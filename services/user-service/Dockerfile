# ==============================================================================
# DOCKERFILE - MICROSERVICIO DE USUARIOS (Multi-stage Build)
# Además de compilar NestJS, incluye los correos demo (seeds) para poblar la BD
# automáticamente la primera vez que arranca Docker Compose.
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

# Copia el código compilado, el script de carga inicial y los correos institucionales demo
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/seeds ./seeds

EXPOSE 3000

# Al iniciar: 1) verifica/inserta correos demo sin duplicarlos, 2) arranca NestJS
CMD ["sh", "-c", "node scripts/seed-authorized-emails.mjs && node dist/main.js"]
