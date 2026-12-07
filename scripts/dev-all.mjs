import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';

const rootDir = process.cwd();
const composeMongoHosts = new Set([
  'catalog-mongo',
  'user-mongo',
  'orders-mongo',
  'payments-mongo',
  'recommendations-mongo',
]);

// Función auxiliar: si el .env tiene nombres de Docker (catalog-mongo), los cambia a 127.0.0.1 para correr local
function getLocalMongoUri(configuredUri, fallbackUri) {
  const uri = configuredUri || fallbackUri;
  const parsedUri = new URL(uri);
  if (composeMongoHosts.has(parsedUri.hostname)) {
    parsedUri.hostname = '127.0.0.1';
  }
  return parsedUri.toString();
}

// Función auxiliar: comprueba si MongoDB está encendido antes de lanzar los microservicios
function canConnectToLocalMongo(uri) {
  const { hostname, port } = new URL(uri);
  if (hostname !== 'localhost' && hostname !== '127.0.0.1') {
    return Promise.resolve(true);
  }

  return new Promise((resolveConnection) => {
    const socket = createConnection({
      host: hostname,
      port: Number(port) || 27017,
    });
    socket.setTimeout(1000);
    socket.once('connect', () => {
      socket.destroy();
      resolveConnection(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolveConnection(false);
    });
    socket.once('error', () => resolveConnection(false));
  });
}

// Función auxiliar: lee el archivo .env de la raíz para compartir JWT_SECRET y URIs de MongoDB
function loadDotEnv() {
  const envPath = resolve(rootDir, '.env');
  const parsed = {};
  if (!existsSync(envPath)) return parsed;

  const content = readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();
    parsed[key] = val;
  }
  return parsed;
}

const fileEnv = loadDotEnv();
const baseEnv = {
  ...process.env,
  ...fileEnv,
  JWT_SECRET:
    process.env.JWT_SECRET ||
    fileEnv.JWT_SECRET ||
    'univalle-shop-dev-jwt-secret-2026-super-seguro',
};

const services = [
  {
    id: 'catalog-service',
    name: 'CATALOG',
    color: '\x1b[36m', // Cyan
    cwd: resolve(rootDir, 'services/catalog-service'),
    command: 'npm',
    args: ['run', 'start:dev'],
    env: {
      ...baseEnv,
      PORT: '3002',
      MONGODB_URI: getLocalMongoUri(
        baseEnv.CATALOG_MONGODB_URI,
        'mongodb://127.0.0.1:27017/univalle-catalog',
      ),
    },
  },
  {
    id: 'user-service',
    name: 'USERS  ',
    color: '\x1b[32m', // Green
    cwd: resolve(rootDir, 'services/user-service'),
    command: 'npm',
    args: ['run', 'start:dev'],
    env: {
      ...baseEnv,
      PORT: '3003',
      MONGODB_URI: getLocalMongoUri(
        baseEnv.USER_MONGODB_URI,
        'mongodb://127.0.0.1:27017/univalle_users',
      ),
    },
  },
  {
    id: 'orders-service',
    name: 'ORDERS ',
    color: '\x1b[35m', // Magenta
    cwd: resolve(rootDir, 'services/orders-service'),
    command: 'npm',
    args: ['run', 'start:dev'],
    env: {
      ...baseEnv,
      PORT: '3004',
      MONGODB_URI: getLocalMongoUri(
        baseEnv.ORDERS_MONGODB_URI,
        'mongodb://127.0.0.1:27017/univalle_orders',
      ),
    },
  },
  {
    id: 'payments-service',
    name: 'PAYMENTS',
    color: '\x1b[94m',
    cwd: resolve(rootDir, 'services/payments-service'),
    command: 'npm',
    args: ['run', 'start:dev'],
    env: {
      ...baseEnv,
      PORT: '3007',
      MONGODB_URI: getLocalMongoUri(
        baseEnv.PAYMENTS_MONGODB_URI,
        'mongodb://127.0.0.1:27017/univalle_payments',
      ),
      ORDERS_SERVICE_URL: 'http://localhost:3004',
    },
  },
  {
    id: 'recommendation-service',
    name: 'RECOMMEND',
    color: '\x1b[96m',
    cwd: resolve(rootDir, 'services/recommendation-service'),
    command: 'npm',
    args: ['run', 'start:dev'],
    env: {
      ...baseEnv,
      PORT: '3005',
      MONGODB_URI: getLocalMongoUri(
        baseEnv.RECOMMENDATIONS_MONGODB_URI,
        'mongodb://127.0.0.1:27017/univalle_recommendations',
      ),
      CATALOG_SERVICE_URL: 'http://localhost:3002',
    },
  },
  {
    id: 'search-service',
    name: 'SEARCH  ',
    color: '\x1b[95m',
    cwd: resolve(rootDir, 'services/search-service'),
    command: 'npm',
    args: ['run', 'start:dev'],
    env: {
      ...baseEnv,
      PORT: '3006',
      CATALOG_SERVICE_URL: 'http://localhost:3002',
    },
  },
  {
    id: 'api-gateway',
    name: 'GATEWAY',
    color: '\x1b[33m', // Yellow
    cwd: resolve(rootDir, 'api-gateway'),
    command: 'npm',
    args: ['run', 'start:dev'],
    env: {
      ...baseEnv,
      PORT: '3000',
      CATALOG_SERVICE_URL: 'http://localhost:3002',
      USER_SERVICE_URL: 'http://localhost:3003',
      ORDERS_SERVICE_URL: 'http://localhost:3004',
      RECOMMENDATIONS_SERVICE_URL: 'http://localhost:3005',
      SEARCH_SERVICE_URL: 'http://localhost:3006',
    },
  },
  {
    id: 'frontend',
    name: 'FRONT  ',
    color: '\x1b[34m', // Blue
    cwd: resolve(rootDir, 'frontend'),
    command: 'npm',
    args: ['run', 'dev'],
    env: {
      ...baseEnv,
      VITE_API_GATEWAY_URL: 'http://localhost:3000',
    },
  },
];

const activeServices = services;
const serviceById = new Map(activeServices.map((service) => [service.id, service]));
const resetColor = '\x1b[0m';
const serviceStates = new Map(
  activeServices.map((service) => [
    service.id,
    { enabled: true, child: null, restartTimer: null, stopping: false },
  ]),
);
let isShuttingDown = false;

console.log('\n========================================================');
console.log(' 🚀 Iniciando Univalle Shop (Todos los servicios en 1 terminal)');
console.log('--------------------------------------------------------');
console.log(' • Frontend (React/Vite) : http://localhost:5173');
console.log(' • Vista Carrito directa : http://localhost:5173/cart');
console.log(' • API Gateway           : http://localhost:3000');
console.log(' • Catalog Service       : http://localhost:3002');
console.log(' • User Service          : http://localhost:3003');
console.log(' • Orders Service        : http://localhost:3004');
console.log(' • Payments Service      : http://localhost:3007');
console.log(' • Recommendation Service: http://localhost:3005');
console.log(' • Search Service        : http://localhost:3006');
console.log('\nComandos: stop <servicio> | start <servicio> | status | help | exit');
console.log('========================================================\n');

const mongoServices = activeServices.filter((service) => service.env.MONGODB_URI);
const unavailableMongoServices = (
  await Promise.all(
    mongoServices.map(async (service) => ({
      service,
      available: await canConnectToLocalMongo(service.env.MONGODB_URI),
    })),
  )
)
  .filter(({ available }) => !available)
  .map(({ service }) => service);

if (unavailableMongoServices.length > 0) {
  const unavailableEndpoints = unavailableMongoServices.map((service) => {
    const { hostname, port } = new URL(service.env.MONGODB_URI);
    return `${service.name.trim()} (${hostname}:${port || 27017})`;
  });
  console.error(
    `MongoDB no responde para: ${unavailableEndpoints.join(', ')}. Inícialo o revisa la configuración antes de ejecutar este comando.`,
  );
  process.exit(1);
}

function prefixLines(tag, color, stream, target) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.trim()) {
        target.write(`${color}[${tag}]${resetColor} ${line}\n`);
      }
    }
  });
}

// Función para arrancar cada servicio y reiniciarlo automáticamente si se llega a caer
function launchService(svc) {
  const state = serviceStates.get(svc.id);
  if (!state.enabled || isShuttingDown || state.child) return;

  const child = spawn(svc.command, svc.args, {
    cwd: svc.cwd,
    env: svc.env,
    shell: true,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  state.child = child;
  prefixLines(svc.name, svc.color, child.stdout, process.stdout);
  prefixLines(svc.name, svc.color, child.stderr, process.stderr);

  child.on('error', (error) => {
    console.error(`${svc.color}[${svc.name}]${resetColor} no pudo iniciar: ${error.message}`);
  });

  child.on('exit', (code) => {
    if (state.child === child) state.child = null;
    if (state.enabled && !isShuttingDown && code !== null && code !== 0) {
      console.error(
        `${svc.color}[${svc.name}]${resetColor} finalizó con código ${code}. Reiniciando automáticamente en 1.5s...`,
      );
      state.restartTimer = setTimeout(() => {
        state.restartTimer = null;
        if (state.enabled && !isShuttingDown) {
          launchService(svc);
        }
      }, 1500);
    }
  });
}

function terminateProcessTree(child) {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
    });
  } else {
    process.kill(-child.pid, 'SIGTERM');
  }
}

async function stopService(serviceId) {
  const service = serviceById.get(serviceId);
  if (!service) {
    console.error(`Servicio desconocido: ${serviceId}. Usa "help" para ver los nombres disponibles.`);
    return;
  }

  const state = serviceStates.get(serviceId);
  if (state.stopping) {
    console.log(`${serviceId} ya se está deteniendo.`);
    return;
  }

  state.enabled = false;
  state.stopping = true;
  if (state.restartTimer) {
    clearTimeout(state.restartTimer);
    state.restartTimer = null;
  }

  const child = state.child;
  if (!child) {
    state.stopping = false;
    console.log(`${serviceId} ya está detenido.`);
    return;
  }

  try {
    const exited = new Promise((resolveExit) => child.once('exit', resolveExit));
    terminateProcessTree(child);
    await exited;
    state.stopping = false;
    console.log(`${serviceId} detenido.`);
  } catch (error) {
    state.stopping = false;
    state.enabled = true;
    console.error(`No se pudo detener ${serviceId}: ${error.message}`);
  }
}

function startService(serviceId) {
  const service = serviceById.get(serviceId);
  if (!service) {
    console.error(`Servicio desconocido: ${serviceId}. Usa "help" para ver los nombres disponibles.`);
    return;
  }

  const state = serviceStates.get(serviceId);
  if (state.stopping) {
    console.log(`Espera a que ${serviceId} termine de detenerse antes de iniciarlo.`);
    return;
  }

  if (state.enabled && state.child) {
    console.log(`${serviceId} ya está ejecutándose.`);
    return;
  }

  if (state.restartTimer) {
    clearTimeout(state.restartTimer);
    state.restartTimer = null;
  }
  state.enabled = true;
  launchService(service);
  console.log(`${serviceId} iniciado.`);
}

function showStatus() {
  for (const service of activeServices) {
    const state = serviceStates.get(service.id);
    const status = state.stopping
      ? 'deteniéndose'
      : state.child
        ? 'ejecutándose'
        : state.enabled
          ? 'iniciando'
          : 'detenido';
    console.log(`${service.id}: ${status}`);
  }
}

for (const svc of activeServices) {
  launchService(svc);
}

const terminal = createInterface({ input: process.stdin });
terminal.on('line', (input) => {
  const [command, serviceId] = input.trim().toLowerCase().split(/\s+/, 2);
  if (!command) return;

  if (command === 'stop' && serviceId) {
    void stopService(serviceId);
  } else if (command === 'start' && serviceId) {
    startService(serviceId);
  } else if (command === 'status') {
    showStatus();
  } else if (command === 'help') {
    console.log(
      `Comandos: stop <${[...serviceById.keys()].join('|')}>, start <servicio>, status, exit`,
    );
  } else if (command === 'exit' || command === 'quit') {
    shutdown();
  } else {
    console.log('Comando no reconocido. Escribe "help" para ver las opciones.');
  }
});

function shutdown() {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log('\n🛑 Deteniendo todos los servicios de Univalle Shop...');
  terminal.close();
  for (const [serviceId, state] of serviceStates) {
    state.enabled = false;
    if (state.restartTimer) clearTimeout(state.restartTimer);
    const child = state.child;
    if (!child?.pid) continue;
    try {
      terminateProcessTree(child);
    } catch {
      console.error(`No se pudo detener ${serviceId} durante el cierre.`);
    }
  }
  process.exit(0);
}

terminal.on('SIGINT', shutdown);
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
