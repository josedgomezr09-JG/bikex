// Copia la app web de VehiX (la raíz del repositorio) dentro de www/ para empacarla en la app nativa
// y le agrega el puente nativo (vehix-nativo.js, hecho con esbuild a partir de src/vehix-nativo.js).
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const aqui = dirname(fileURLToPath(import.meta.url));
const app = join(aqui, '..');
const raiz = join(app, '..');
const www = join(app, 'www');

// Lo que forma la app web. Nada de pruebas, servidor, Android viejo ni documentos.
const ARCHIVOS = ['index.html', 'nube.js', 'config.js', 'manifest.json', 'terminos.html', 'privacidad.html', 'eliminar-cuenta.html'];
const CARPETAS = ['lib', 'icons', 'img'];

rmSync(www, { recursive: true, force: true });
mkdirSync(www, { recursive: true });
for (const f of ARCHIVOS) if (existsSync(join(raiz, f))) cpSync(join(raiz, f), join(www, f));
for (const d of CARPETAS) if (existsSync(join(raiz, d))) cpSync(join(raiz, d), join(www, d), { recursive: true });
// íconos y logos sueltos en la raíz (png/svg/ico)
for (const f of readdirSync(raiz)) if (/\.(png|svg|ico|webp)$/i.test(f)) cpSync(join(raiz, f), join(www, f));

buildSync({
  entryPoints: [join(app, 'src', 'vehix-nativo.js')],
  bundle: true, minify: true, format: 'iife', target: ['es2020', 'safari15', 'chrome90'],
  outfile: join(www, 'vehix-nativo.js'), legalComments: 'none',
});

// El puente va antes que cualquier otro script, para que window.VehiXNative exista desde el inicio
const p = join(www, 'index.html');
let html = readFileSync(p, 'utf8');
if (!html.includes('vehix-nativo.js')) html = html.replace(/<script/i, '<script src="vehix-nativo.js"></script>\n<script');
writeFileSync(p, html);
console.log('www listo:', ARCHIVOS.filter(f => existsSync(join(www, f))).length, 'archivos + puente nativo');
