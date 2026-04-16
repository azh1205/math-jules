import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, extname } from 'node:path';

const DIST_DIR = 'dist';
const TARGET_EXTENSIONS = new Set(['.html', '.js']);

function walk(dir) {
  const entries = readdirSync(dir);

  for (const entry of entries) {
    const fullPath = join(dir, entry);
    const stats = statSync(fullPath);

    if (stats.isDirectory()) {
      walk(fullPath);
      continue;
    }

    if (!TARGET_EXTENSIONS.has(extname(fullPath))) {
      continue;
    }

    const original = readFileSync(fullPath, 'utf8');
    const updated = original
      .replaceAll('"/_expo/', '"./_expo/')
      .replaceAll("'/_expo/", "'./_expo/")
      .replaceAll('"/assets/', '"./assets/')
      .replaceAll("'/assets/", "'./assets/")
      .replaceAll('"/favicon.ico"', '"./favicon.ico"')
      .replaceAll("'/favicon.ico'", "'./favicon.ico'");

    if (updated !== original) {
      writeFileSync(fullPath, updated);
      console.log(`Rewrote paths in ${fullPath}`);
    }
  }
}

try {
  walk(DIST_DIR);
} catch (error) {
  console.error('Failed to rewrite exported web paths:', error);
  process.exitCode = 1;
}
