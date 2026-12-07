# ==============================================================================
# DOCKERFILE - FRONTEND (React + Vite servido con Nginx)
# Etapa 1 compila React a archivos estáticos (HTML, CSS, JS).
# Etapa 2 entrega esos archivos con Nginx (muy rápido y liviano).
# ==============================================================================

# --- ETAPA 1: CONSTRUCCIÓN DEL FRONTEND ---
FROM node:22-alpine AS builder

WORKDIR /app

# Instala dependencias de React y Vite
COPY package*.json ./
RUN npm ci

# Compila la aplicación React en la carpeta /dist
COPY . .
RUN npm run build

# --- ETAPA 2: SERVIDOR WEB NGINX ---
FROM nginx:1.27-alpine

# Copia nuestra configuración de Nginx (proxy hacia api-gateway y soporte SPA)
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Copia los archivos compilados de React a la carpeta pública de Nginx
COPY --from=builder /app/dist /usr/share/nginx/html

# Nginx atiende el tráfico web en el puerto 80 dentro del contenedor
EXPOSE 80
