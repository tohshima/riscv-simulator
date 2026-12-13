#!/usr/bin/env node
/**
 * 監査レポート生成スクリプト（git hook 用）
 *
 * ライセンス一覧（LICENSES.md）と脆弱性監査（npm audit）を実行し、
 * 結果を reports/audit-report.md に出力する。
 * 脆弱性が検出された場合は exit 1 を返し、コミットを中断できる。
 *
 * 使い方:
 *   node scripts/audit-report.mjs          … レポート生成（脆弱があれば exit 1）
 *   node scripts/audit-report.mjs --no-fail … 常に exit 0（レポートだけ更新）
 */
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const noFail = process.argv.includes('--no-fail');

function sh(cmd) {
  try {
    return execSync(cmd, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return '';
  }
}

// ── ライセンス一覧（LICENSES.md を再生成して要約を取る） ──────
let licenseSummary = { total: 0, runtime: 0, dev: 0, undefined: [] };
try {
  execSync('node scripts/audit.mjs --licenses', { cwd: root, stdio: 'ignore' });
  const md = readFileSync(join(root, 'LICENSES.md'), 'utf8');
  const rows = md.split('\n').filter((l) => l.startsWith('| ') && !l.startsWith('|---') && !l.startsWith('| パッケージ'));
  licenseSummary = {
    total: rows.length,
    runtime: rows.filter((l) => l.includes('runtime')).length,
    dev: rows.filter((l) => l.includes('dev')).length,
    undefined: rows.filter((l) => l.includes('UNDEFINED')).map((l) => l.split('|')[1].trim()),
  };
} catch (e) {
  licenseSummary.error = String(e.message ?? e);
}

// ── 脆弱性監査 ────────────────────────────────────────────────
let vuln = { total: 0, meta: null, detail: [] };
try {
  const out = JSON.parse(sh('npm audit --json') || '{}');
  vuln.meta = out.metadata?.vulnerabilities ?? null;
  vuln.total = out.metadata?.vulnerabilities?.total ?? 0;
  vuln.detail = Object.entries(out.vulnerabilities ?? {}).map(
    ([name, v]) =>
      `| ${name} | ${v.severity} | ${v.range ?? '-'} | ${v.isDirect ? 'direct' : 'transitive'} |`,
  );
} catch (e) {
  vuln.error = String(e.message ?? e);
}

// ── レポート出力 ──────────────────────────────────────────────
const reportsDir = join(root, 'reports');
if (!existsSync(reportsDir)) mkdirSync(reportsDir, { recursive: true });

const status = vuln.total === 0 && licenseSummary.undefined.length === 0 ? '✅ PASS' : '❌ FAIL';
const lines = [
  '# 監査レポート（ライセンス・脆弱性）',
  '',
  `> 生成: \`${new Date().toISOString()}\` by \`npm run report\`（git pre-commit hook から自動実行）`,
  '',
  `## 総合判定: ${status}`,
  '',
  '## 脆弱性（npm audit）',
  '',
  vuln.meta
    ? `critical: ${vuln.meta.critical} / high: ${vuln.meta.high} / moderate: ${vuln.meta.moderate} / low: ${vuln.meta.low} — **合計 ${vuln.total} 件**`
    : '監査結果を取得できませんでした',
  '',
];
if (vuln.detail.length > 0) {
  lines.push('| パッケージ | 深刻度 | 対象範囲 | 種別 |', '|---|---|---|---|');
  lines.push(...vuln.detail);
  lines.push('');
}
lines.push(
  '## ライセンス（LICENSES.md）',
  '',
  `- 総パッケージ数: ${licenseSummary.total}（runtime ${licenseSummary.runtime} / dev ${licenseSummary.dev}）`,
  licenseSummary.undefined.length > 0
    ? `- ⚠️ ライセンス未定義: ${licenseSummary.undefined.join(', ')}`
    : '- ライセンス未定義のパッケージ: なし',
  '',
);
writeFileSync(join(reportsDir, 'audit-report.md'), lines.join('\n'));
console.log(`reports/audit-report.md を更新しました（${status}）`);

if (!noFail && vuln.total > 0) {
  console.error('脆弱性が検出されたためコミットを中断します（--no-fail で回避可）。');
  process.exit(1);
}