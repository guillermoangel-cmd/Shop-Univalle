import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const components = [
  'frontend',
  'api-gateway',
  'services/catalog-service',
  'services/user-service',
  'services/orders-service',
  'services/payments-service',
  'services/search-service',
  'services/recommendation-service',
];

for (const component of components) {
  const componentDir = resolve(rootDir, component);
  const packageJson = resolve(componentDir, 'package.json');
  const packageLock = resolve(componentDir, 'package-lock.json');

  if (!existsSync(packageJson) || !existsSync(packageLock)) {
    console.error(
      `No se puede instalar ${component}: falta ${!existsSync(packageJson) ? 'package.json' : 'package-lock.json'}.`,
    );
    process.exit(1);
  }
}

for (const component of components) {
  console.log(`\n📦 Instalando dependencias de ${component}...`);

  const result = await new Promise((resolveResult, reject) => {
    const child = spawn('npm', ['install'], {
      cwd: resolve(rootDir, component),
      shell: process.platform === 'win32',
      stdio: 'inherit',
    });

    child.once('error', reject);
    child.once('close', (code) => resolveResult(code));
  }).catch((error) => {
    console.error(`No se pudo ejecutar npm install para ${component}:`, error.message);
    process.exit(1);
  });

  if (result !== 0) {
    console.error(`La instalación de ${component} falló con código ${result}.`);
    process.exit(result ?? 1);
  }
}

console.log('\n✅ Dependencias instaladas en todos los componentes.');
