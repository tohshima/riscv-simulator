#!/usr/bin/env node
/**
 * ライブラリのライセンス／脆弱性監査スクリプト
 *
 * 使い方:
 *   npm run audit:licenses   … 依存パッケージのライセンス一覧を表示し LICENSES.md を生成
 *   npm run audit:vuln       … 脆弱性監査（dev 依存を含む）。脆弱があれば落とす
 *   npm run audit:all        … 両方実行
 *
 * 依存ライセンスの正信息は package-lock.json から直接読む
 * （license-checker の --production は本プロジェクト自身を UNLICENSED と誤表示するため）。
 */
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const doLicenses = args.length === 0 || args.includes('--licenses');
const doVuln = args.length === 0 || args.includes('--vuln');

// ── ライセンス一覧 ────────────────────────────────────────────
function listLicenses() {
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
  const rootPkg = lock.packages?.[''] ?? {};
  const runtimeDeps = new Set([
    ...Object.keys(rootPkg.dependencies ?? {}),
    ...Object.keys(rootPkg.devDependencies ?? {}),
  ]);
  const rows = new Map();
  // lock の packages はキーが "node_modules/<name>"（ネストed は deeper プレフィックス）。
  // 各パッケージの dev フラグは lock 側の dev: true で判定できる。
  for (const [path, info] of Object.entries(lock.packages ?? {})) {
    if (!path.startsWith('node_modules/') || !info) continue;
    const name = path.split('node_modules/').pop();
    if (runtimeDeps.has(name)) continue; // direct dep は後で必ず runtime として扱う
    if (!rows.has(name)) {
      rows.set(name, {
        version: info.version ?? '?',
        license: info.license || 'UNDEFINED',
        dev: !!info.dev,
      });
    }
  }
  // runtime（配布ページに同梱されるもの）を先頭に確定させる
  const direct = [
    ...Object.keys(rootPkg.dependencies ?? {}),
    'scheduler', // react-dom の直接依存（lock 上 dev=false）
  ];
  for (const name of new Set(direct)) {
    const info = lock.packages?.[`node_modules/${name}`];
    rows.set(name, {
      version: info?.version ?? '?',
      license: info?.license || 'UNDEFINED',
      dev: false,
    });
  }

  const sorted = [...rows.entries()].sort(([a], [b]) => a.localeCompare(b));
  const lines = [];
  lines.push('# ライブラリライセンス一覧');
  lines.push('');
  lines.push(`このファイルは \`npm run audit:licenses\` で自動生成されます（手編集禁止）。`);
  lines.push(`生成日時: ${new Date().toISOString()}`);
  lines.push('');
  lines.push('| パッケージ | バージョン | ライセンス | 区分 |');
  lines.push('|---|---|---|---|');
  for (const [name, info] of sorted) {
    lines.push(`| ${name} | ${info.version} | ${info.license} | ${info.dev ? 'dev（開発時のみ・配布物不含）' : 'runtime（配布物に同梱）' } |`);
  }
  lines.push('');
  lines.push('## 本プロジェクト');
  lines.push('');
  lines.push('riscv-simulator は MIT License で公開しています（[LICENSE](LICENSE) 参照）。');
  lines.push('');
  lines.push('## サードパーティライセンス全文');
  lines.push('');
  lines.push('- React / React DOM / Scheduler: MIT — https://github.com/facebook/react/blob/main/LICENSE');
  lines.push('- js-tokens: MIT — https://github.com/lydell/js-tokens/blob/main/LICENSE.md');
  lines.push('- loose-envify: MIT — https://github.com/zertosh/loose-envify/blob/main/LICENSE');
  lines.push('- TypeScript: Apache-2.0 — https://github.com/microsoft/TypeScript/blob/main/LICENSE.txt');
  lines.push('- source-map-js: BSD-3-Clause — https://github.com/7rulnik/source-map-js/blob/main/LICENSE');
  lines.push('- Vite / Vitest / Rollup / PostCSS ほか dev ツール: MIT / ISC（開発・ビルド時にのみ使用、公開ページには含まれない）');
  lines.push('');

  writeFileSync(join(root, 'LICENSES.md'), lines.join('\n'));
  console.log(`LICENSES.md を生成しました（${sorted.length} パッケージ）`);
  const undefinedLicense = sorted.filter(([, i]) => i.license === 'UNDEFINED');
  if (undefinedLicense.length > 0) {
    console.warn('警告: ライセンス未定義のパッケージ:', undefinedLicense.map(([n]) => n).join(', '));
  }
  for (const [name, info] of sorted) {
    console.log(`  ${info.dev ? '[dev]  ' : '[rt]   '}${name}@${info.version}  ${info.license}`);
  }
}

// ── 脆弱性監査 ────────────────────────────────────────────────
function auditVuln() {
  try {
    const out = execSync('npm audit --json', { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const meta = JSON.parse(out).metadata.vulnerabilities;
    const total = Object.values(meta).reduce((a, b) => a + b, 0);
    console.log(`脆弱性: ${JSON.stringify(meta)}`);
    if (total > 0) {
      console.error('脆弱性が検出されました。`npm audit` で詳細を確認してください。');
      process.exit(1);
    }
    console.log('脆弱性はありません。');
  } catch (e) {
    console.error(e.stderr || e.message);
    console.error('脆弱性が検出されたか、監査に失敗しました。');
    process.exit(1);
  }
}

if (doLicenses) listLicenses();
if (doVuln) auditVuln();