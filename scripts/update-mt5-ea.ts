import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import { fileURLToPath } from 'url';
import { getMql5EaCode } from '../src/utils/mql5Template';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function findMt5ExpertsDirs(): string[] {
  const dirs: string[] = [];
  const appData = process.env.APPDATA || '';
  const home = process.env.HOME || '/home/danutz';

  const potentialBases = [
    path.join(appData, 'MetaQuotes', 'Terminal'),
    path.join(home, '.mt5', 'drive_c', 'users', 'danutz', 'AppData', 'Roaming', 'MetaQuotes', 'Terminal'),
    path.join(home, '.wine', 'drive_c', 'users', 'danutz', 'AppData', 'Roaming', 'MetaQuotes', 'Terminal'),
    path.join(home, '.mt5', 'drive_c', 'Program Files', 'MetaTrader 5'),
    path.join(home, '.wine', 'drive_c', 'Program Files', 'MetaTrader 5'),
  ];

  for (const base of potentialBases) {
    if (!fs.existsSync(base)) continue;

    // Check direct MQL5/Experts
    const directExperts = path.join(base, 'MQL5', 'Experts');
    if (fs.existsSync(directExperts)) {
      if (!dirs.includes(directExperts)) dirs.push(directExperts);
      const adv = path.join(directExperts, 'Advisors');
      if (fs.existsSync(adv) && !dirs.includes(adv)) dirs.push(adv);
    }

    // Check terminal hashes
    try {
      const entries = fs.readdirSync(base, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory()) {
          const expertsDir = path.join(base, entry.name, 'MQL5', 'Experts');
          if (fs.existsSync(expertsDir) && !dirs.includes(expertsDir)) {
            dirs.push(expertsDir);
            const adv = path.join(expertsDir, 'Advisors');
            if (fs.existsSync(adv) && !dirs.includes(adv)) dirs.push(adv);
          }
        }
      }
    } catch (e) {}
  }

  return dirs;
}

function findMetaEditor(): string | null {
  const home = process.env.HOME || '/home/danutz';
  const candidates = [
    path.join(process.env.APPDATA || '', 'MetaTrader 5', 'metaeditor64.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'MetaTrader 5', 'metaeditor64.exe'),
    'C:\\Program Files\\MetaTrader 5\\metaeditor64.exe',
    'C:\\Program Files (x86)\\MetaTrader 5\\metaeditor64.exe',
    path.join(home, '.mt5', 'drive_c', 'Program Files', 'MetaTrader 5', 'MetaEditor64.exe'),
    path.join(home, '.wine', 'drive_c', 'Program Files', 'MetaTrader 5', 'MetaEditor64.exe'),
  ];

  for (const c of candidates) {
    if (fs.existsSync(c)) {
      return c;
    }
  }
  return null;
}

interface CompileOutcome {
  ok: boolean;
  result: string;
  errors: string[];
}

/** When MetaEditor lives inside a Wine prefix, returns the prefix root (e.g. ~/.mt5). */
export function findWinePrefix(metaEditorPath: string): string | null {
  const marker = `${path.sep}drive_c${path.sep}`;
  const idx = metaEditorPath.indexOf(marker);
  if (idx < 0) return null;
  return metaEditorPath.slice(0, idx) || path.sep;
}

/** Wine exposes the host filesystem root as Z:, so every host path can be passed through. */
function toCompilerPath(hostPath: string, winePrefix: string | null): string {
  if (!winePrefix) return hostPath;
  return `Z:${path.resolve(hostPath).replace(/\//g, '\\')}`;
}

/**
 * Compiles one .mq5 through MetaEditor and reads the real result from its log.
 * MetaEditor exits non-zero even on success (always under Wine), so the log is the only truth.
 */
export function compileMql5File(
  metaEditorPath: string,
  sourcePath: string,
  winePrefix: string | null
): CompileOutcome {
  // MetaEditor nu scrie logul daca numele contine spatii, deci il curatam.
  const logTag = path.basename(sourcePath, '.mq5').replace(/[^A-Za-z0-9_-]+/g, '_');
  const logPath = path.join(os.tmpdir(), `marketai_ea_${logTag}_${process.pid}.log`);
  try { fs.unlinkSync(logPath); } catch (_) {}

  // MetaEditor refuza orice cale care contine spatii (nu scrie nici log, nici .ex5), deci pentru
  // fisierele cu spatii in nume compilam o copie temporara fara spatii si copiem .ex5 inapoi.
  const installDir = path.dirname(metaEditorPath);
  let compileSource = sourcePath;
  let tempSource: string | null = null;
  if (/\s/.test(path.basename(sourcePath))) {
    tempSource = path.join(path.dirname(sourcePath), `__marketai_tmp_${logTag}.mq5`);
    try {
      fs.copyFileSync(sourcePath, tempSource);
      compileSource = tempSource;
    } catch (_) {
      tempSource = null;
    }
  }
  const tempEx5 = tempSource ? tempSource.replace(/\.mq5$/i, '.ex5') : null;
  const cleanupTemp = () => {
    for (const tmp of [tempSource, tempEx5]) {
      if (!tmp) continue;
      try { fs.unlinkSync(tmp); } catch (_) {}
    }
  };

  // Rulam din folderul de instalare si dam calea relativa, ca sa evitam caile absolute cu spatii.
  const relativeSource = path.relative(installDir, compileSource);
  const useRelative = relativeSource !== '' && !relativeSource.startsWith('..') && !path.isAbsolute(relativeSource);
  const compilerSource = useRelative ? relativeSource.replace(/\//g, '\\') : toCompilerPath(compileSource, winePrefix);

  try {
    execFileSync(metaEditorPath, [
      `/compile:${compilerSource}`,
      `/log:${toCompilerPath(logPath, winePrefix)}`,
    ], {
      cwd: installDir,
      stdio: 'ignore',
      timeout: 120000,
      env: winePrefix ? { ...process.env, WINEPREFIX: winePrefix, WINEDEBUG: '-all' } : process.env,
    });
  } catch (_) {
    // Non-zero exit is expected even for a successful build; keep going and read the log.
  }

  if (!fs.existsSync(logPath)) {
    cleanupTemp();
    return { ok: false, result: 'MetaEditor nu a produs log de compilare', errors: [] };
  }

  const raw = fs.readFileSync(logPath);
  try { fs.unlinkSync(logPath); } catch (_) {}

  const isUtf16 = (raw.length >= 2 && raw[0] === 0xff && raw[1] === 0xfe) || (raw.length > 2 && raw[1] === 0x00);
  const text = isUtf16 ? raw.toString('utf16le') : raw.toString('utf8');
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const resultLine = lines.find((line) => /^Result:/i.test(line)) || '';
  const summary = resultLine.match(/Result:\s*(\d+)\s+errors?,\s*(\d+)\s+warnings?/i);
  const errors = lines.filter((line) => /:\s*error\b/i.test(line));
  const ok = Boolean(summary) && Number(summary![1]) === 0;

  if (tempSource) {
    if (ok && tempEx5 && fs.existsSync(tempEx5)) {
      try {
        fs.copyFileSync(tempEx5, sourcePath.replace(/\.mq5$/i, '.ex5'));
      } catch (_) {}
    }
    cleanupTemp();
  }

  const renameTemp = (line: string) =>
    tempSource ? line.split(path.basename(tempSource)).join(path.basename(sourcePath)) : line;

  return {
    ok,
    result: renameTemp(resultLine || lines[lines.length - 1] || 'fara rezultat in log'),
    errors: errors.map(renameTemp),
  };
}

/** Numele sub care a fost publicat EA-ul de-a lungul timpului (fara extensie). */
const EA_BASENAMES = ['MarketAI_Bridge', 'MarketAI-Bridge', 'MT5', 'MarketAi'];
const CANONICAL_EA_BASENAME = 'MarketAI_Bridge';

/**
 * Fisierele EA care trebuie intretinute intr-un director: doar cele care exista deja,
 * ca sa nu recreem aliasuri pe care utilizatorul le-a sters. Daca nu exista niciunul, il cream
 * pe cel canonic.
 */
function resolveEaTargets(expertsDir: string): string[] {
  const existing = EA_BASENAMES
    .map((name) => path.join(expertsDir, `${name}.mq5`))
    .filter((target) => fs.existsSync(target));

  return existing.length > 0 ? existing : [path.join(expertsDir, `${CANONICAL_EA_BASENAME}.mq5`)];
}

export function updateMt5Ea(): void {
  console.log('🔄 Sincronizare automata Expert Advisor MarketAI in MT5...');

  const expertsDirs = findMt5ExpertsDirs();
  if (expertsDirs.length === 0) {
    console.warn('⚠️ Nu a fost gasit niciun director MT5 Experts in AppData.');
    return;
  }

  const metaEditor = findMetaEditor();
  if (!metaEditor) {
    console.warn('⚠️ MetaEditor64.exe nu a fost gasit.');
  }
  const winePrefix = metaEditor ? findWinePrefix(metaEditor) : null;
  const failedCompiles: string[] = [];
  // Acelasi cod sursa => acelasi .ex5, deci o singura compilare pe continut si copiem rezultatul.
  const compiledByHash = new Map<string, string>();
  let compiledCount = 0;
  let skippedCount = 0;

  for (const expertsDir of expertsDirs) {
    console.log(`📁 Director gasit: ${expertsDir}`);

    const targets = resolveEaTargets(expertsDir);
    const bridgeFile = targets[0];
    let apiKey = process.env.ADMIN_MT5_API_KEY || '';
    if (!apiKey) {
      try {
        const dbPath = path.join(process.cwd(), 'users_cloud_db.json');
        if (fs.existsSync(dbPath)) {
          const dbData = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
          const admin = Object.values(dbData).find((u: any) => u.role === 'admin' || u.username === 'admin') as any;
          if (admin?.mt5ApiKey && admin.mt5ApiKey !== 'mt5_live_admin001_wdyjbn7o') apiKey = admin.mt5ApiKey;
        }
      } catch (_) {}
    }
    if (!apiKey) apiKey = 'mt5_live_YOUR_API_KEY';
    const endpoint = 'https://marketaitrader.eu/api/mt5/signals';
    const updateUrl = 'https://marketaitrader.eu/api/mt5/update';

    // Daca exista deja un fisier, pastram cheia API configurata
    if (fs.existsSync(bridgeFile)) {
      const existing = fs.readFileSync(bridgeFile, 'utf8');
      const keyMatch = existing.match(/InpApiKey\s*=\s*"([^"]+)"/);
      // Cheia veche publicata in istoricul git (revocata pe server) nu se mai pastreaza
      const REVOKED_KEYS = ['mt5_live_admin001_wdyjbn7o', 'mt5_live_token_marketai2026'];
      if (keyMatch && keyMatch[1] && !REVOKED_KEYS.includes(keyMatch[1])) apiKey = keyMatch[1];
    }

    const mqlCode = getMql5EaCode(
      endpoint,
      updateUrl,
      apiKey,
      'https://marketaitrader.eu'
    );

    const codeHash = createHash('sha1').update(mqlCode).digest('hex');

    for (const target of targets) {
      const baseName = path.basename(target);
      const ex5Path = target.replace(/\.mq5$/i, '.ex5');
      const currentCode = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
      const codeChanged = currentCode !== mqlCode;

      if (codeChanged) {
        fs.writeFileSync(target, mqlCode, 'utf8');
        console.log(`💾 Scris cod actualizat: ${baseName}`);
      }

      // Fara modificari de cod si cu .ex5 mai nou decat sursa nu e nevoie de nicio compilare.
      const ex5Stale = !fs.existsSync(ex5Path) || fs.statSync(ex5Path).mtimeMs < fs.statSync(target).mtimeMs;
      if (!codeChanged && !ex5Stale) {
        skippedCount++;
        console.log(`⏩ ${baseName}: neschimbat, compilarea a fost sarita`);
        continue;
      }

      if (!metaEditor) continue;

      const reused = compiledByHash.get(codeHash);
      if (reused && fs.existsSync(reused)) {
        fs.copyFileSync(reused, ex5Path);
        compiledCount++;
        console.log(`📄 ${baseName}: .ex5 copiat din compilarea deja facuta (${path.basename(reused)})`);
        continue;
      }

      const compile = compileMql5File(metaEditor, target, winePrefix);
      console.log(`🔨 Compilare ${baseName}: ${compile.result}`);
      if (compile.ok) {
        compiledCount++;
        compiledByHash.set(codeHash, ex5Path);
      } else {
        failedCompiles.push(baseName);
        console.error(`❌ Erori la compilare ${baseName}:`);
        const details = compile.errors.length > 0 ? compile.errors : [compile.result];
        for (const detail of details) console.error(`   ${detail}`);
      }
    }
  }

  if (failedCompiles.length > 0) {
    throw new Error(`Compilarea EA a esuat pentru: ${[...new Set(failedCompiles)].join(', ')}`);
  }

  // Sincronizare .ex5 intre directoare daca unele au fost compilate de MetaEditor
  const compiledFiles = [
    'MarketAI_Bridge.ex5',
    'MarketAI-Bridge.ex5',
    'MT5.ex5',
    'MarketAi.ex5'
  ];

  for (const f of compiledFiles) {
    let sourcePath: string | null = null;
    let sourceTime = 0;
    for (const d of expertsDirs) {
      const p = path.join(d, f);
      if (fs.existsSync(p)) {
        const mtime = fs.statSync(p).mtimeMs;
        if (mtime > sourceTime) {
          sourceTime = mtime;
          sourcePath = p;
        }
      }
    }

    if (sourcePath && sourceTime > 0) {
      for (const d of expertsDirs) {
        const dest = path.join(d, f);
        // Copiem doar acolo unde exista si sursa .mq5, ca sa nu recreem aliasuri sterse.
        if (!fs.existsSync(dest.replace(/\.ex5$/i, '.mq5'))) continue;
        if (dest !== sourcePath) {
          try {
            fs.copyFileSync(sourcePath, dest);
          } catch (_) {}
        }
      }
    }
  }

  if (metaEditor) {
    console.log(`✅ Toate fisierele EA din MT5 au fost actualizate! (${compiledCount} compilari/copieri .ex5, ${skippedCount} sarite ca neschimbate, 0 erori)`);
  } else {
    console.log('✅ Toate fisierele EA din MT5 au fost actualizate (MetaEditor nu a fost gasit, deci nu au fost compilate).');
  }
}

// Daca este rulat direct prin node / tsx
if (process.argv[1] && (process.argv[1].endsWith('update-mt5-ea.ts') || process.argv[1].endsWith('update-mt5-ea.js'))) {
  try {
    updateMt5Ea();
  } catch (e) {
    console.error(`❌ ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}
