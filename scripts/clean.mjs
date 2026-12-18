import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const keepReleaseCache = process.argv.includes('--keep-release-cache');

/**
 * Recursively calculate total byte size of a file or directory.
 */
function getSizeBytes(targetPath) {
  if (!existsSync(targetPath)) return 0;
  const stat = statSync(targetPath);
  if (!stat.isDirectory()) return stat.size;

  let total = 0;
  for (const entry of readdirSync(targetPath, { withFileTypes: true })) {
    const child = join(targetPath, entry.name);
    if (entry.isSymbolicLink()) continue;
    total += entry.isDirectory() ? getSizeBytes(child) : statSync(child).size;
  }
  return total;
}

/**
 * Collect cache/build paths under apps/*, packages/*, and root without touching node_modules itself.
 */
function collectTargets() {
  const targets = new Set();

  if (keepReleaseCache) {
    targets.add(join(rootDir, 'apps', 'desktop', 'src-tauri', 'target', 'debug'));
    targets.add(join(rootDir, 'apps', 'desktop', 'src-tauri', 'target', 'release', 'bundle'));
  } else {
    targets.add(join(rootDir, 'apps', 'desktop', 'src-tauri', 'target'));
  }

  targets.add(join(rootDir, 'apps', 'desktop', 'src-tauri', 'gen'));
  targets.add(join(rootDir, 'apps', 'web', 'dist'));
  targets.add(join(rootDir, '.vite'));
  targets.add(join(rootDir, '.turbo'));

  const scanDirs = [rootDir];
  for (const group of ['apps', 'packages']) {
    const groupDir = join(rootDir, group);
    if (!existsSync(groupDir)) continue;
    for (const entry of readdirSync(groupDir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        scanDirs.push(join(groupDir, entry.name));
      }
    }
  }

  for (const dir of scanDirs) {
    if (!existsSync(dir)) continue;
    targets.add(join(dir, 'node_modules', '.vite'));
    if (dir !== rootDir) {
      targets.add(join(dir, 'dist'));
      targets.add(join(dir, 'build'));
      targets.add(join(dir, '.vite'));
      targets.add(join(dir, '.turbo'));
    }
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.tsbuildinfo')) {
        targets.add(join(dir, entry.name));
      }
    }
  }

  return Array.from(targets);
}

function formatMiB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

let totalReclaimed = 0;
const removed = [];

for (const target of collectTargets()) {
  if (!existsSync(target)) continue;
  const size = getSizeBytes(target);
  rmSync(target, { recursive: true, force: true });
  totalReclaimed += size;
  removed.push({ path: relative(rootDir, target) || target, size });
}

if (removed.length === 0) {
  console.log('Nothing to clean. Workspace is already clean.');
} else {
  for (const item of removed) {
    console.log(`Removed ${item.path} (${formatMiB(item.size)})`);
  }
  console.log(`Total reclaimed: ${formatMiB(totalReclaimed)}`);
}
