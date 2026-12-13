#!/usr/bin/env node
/**
 * git pre-commit フックをインストールする（npm install 時に prepare で自動実行）。
 *
 * フックの内容: 監査レポート（reports/audit-report.md）を再生成し、
 * 変更されていればそのコミットにレポート含めてステージする。
 * 脆弱性が検出された場合はコミットを中断する。
 *
 * 手動無効化: SKIP_AUDIT_HOOK=1 git commit ...
 */
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

let gitDir;
try {
  gitDir = execSync('git rev-parse --git-dir', { cwd: root, encoding: 'utf8' }).trim();
} catch {
  console.log('git リポジトリでないためフックのインストールをスキップします。');
  process.exit(0);
}

const hooksDir = join(root, gitDir, 'hooks');
if (!existsSync(hooksDir)) mkdirSync(hooksDir, { recursive: true });

const hookPath = join(hooksDir, 'pre-commit');
const hook = `#!/bin/sh
# 監査レポートを再生成してコミットに含める（pre-commit フック）
# 無効化: SKIP_AUDIT_HOOK=1 git commit ...
if [ "$SKIP_AUDIT_HOOK" = "1" ]; then
  exit 0
fi

node scripts/audit-report.mjs
status=$?
if [ $status -ne 0 ]; then
  echo "監査に失敗したためコミットを中断しました。"
  exit $status
fi

git add reports/audit-report.md LICENSES.md 2>/dev/null
exit 0
`;

writeFileSync(hookPath, hook);
chmodSync(hookPath, 0o755);
console.log('pre-commit フックをインストールしました（監査レポート自動生成）。');