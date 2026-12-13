# RISC-V 動的可視化デモ — スーパースカラ / 分岐予測 / Out-of-Order 実行シミュレータ

Webベースで RISC-V (RV32I) CPU の**動的可視化デモ**です。
シミュレータコア（純TypeScript・DOM非依存）が1命令ずつサイクルを模倣し、
その内部状態（リネーム、ROB、Reservation Station、キャッシュ、分岐予測、パイプライン）を
**SVG / CSS アニメーション**でリアルタイム表示します。

---

## 1. 目的

- スーパースカラ（並列発行）の挙動を「見て」理解できるデモ
- Out-of-Order 実行・分岐予測・キャッシュの役割を可視化
- 教育・発表用のインタラクティブツール

## 2. 技術スタック

| 項目 | 採用 | 理由 |
|---|---|---|
| 言語 | TypeScript | 型安全性、シミュレータの構造を型で表現 |
| ビルド | Vite | 高速な HMR / TS サポート |
| UI | React 18 + SVG/CSS | 構造グリッド・パイプライン描画が容易 |
| テスト | vitest | シミュレータコアの単体テスト |
| ISA | RV32I サブセット（M拡張一部） | デモ用途に十分な命令集合 |

## 3. マイクロアーキテクチャ仕様

### 3.1 全体構成

```
            ┌──────────────────────────────────────────────┐
            │                Front-End                      │
  asm ──► [ I-Cache ] ──► [ Fetch/Decode ] ──► [ Branch Predict ]
            └──────────────┬───────────────────────────────┘
                           │ 命令ストリーム（予測通り / 誤予測でsquash）
            ┌──────────────▼───────────────────────────────┐
            │            Rename  (RAT + Free List)          │
            └──────────────┬───────────────────────────────┘
                           │ 物理レジスタ割り当て
            ┌──────────────▼───────────────────────────────┐
            │        Dispatch ──► Reservation Stations      │
            │   ALU×2 / LD×1 / ST×1 / BR×1                  │
            └──────────────┬───────────────────────────────┘
                           │ 発行（wake-up / ready）
            ┌──────────────▼───────────────────────────────┐
            │                 Execute                        │
            │  ALU x2 ─ MUL ─ LD/ST ─ BR(判定)               │
            │       │      CDB (Common Data Bus)             │
            └───────┼──────────┬───────────────────────────┘
                    │          │
            ┌───────▼───┐  ┌───▼──────────┐
            │ D-Cache   │  │  ROB          │
            │ (I/D統合) │  │ (順序 commit)  │
            └───────────┘  └──────────────┘
```

### 3.2 実行ユニット（スーパースカラ）

- **ALU x2**: 整数算術・論理・シフト（2命令/サイクル並列発行可）
- **Load/Store x1**: メモリアクセス（1命令/サイクル）
- **MUL x1**: 乗算（レイテンシ多め）
- **BR x1**: 分岐判定（実行時検証）

### 3.3 キャッシュ（I/D 統合・一時キャッシュ）

- 単一キャッシュ構造（命令・データともここに乗る前提）
- direct-mapped、Way=1
- 命令側: 8エントリ / データ側: 8エントリ
- Hit: 1サイクル / Miss: 8サイクル（固定ペナルティ）
- ストア→ロードのフォワーディングはモデル化（Store Buffer 経由）

### 3.4 分岐予測

- **BTB** (Branch Target Buffer) + **2bit 飽和カウンタ**
- 予測誤りは実行時に検出し、ROB を squash + RAT ロールバック（チェックポイント復元）

### 3.5 Out-of-Order 実行

- Tomasulo 方式の派生: リネーム → RSディスパッチ → 発行 → 実行 → CDB → ROB順序で commit
- リネームテーブル（RAT）でアーキテクチャレジスタ → 物理レジスタをマッピング
- フリーリストで物理レジスタ管理（物理レジスタ数: 64 = アーキ 32 固定 + リネームプール 32）
- 分岐誤予測時は ROB の該当エントリまでを破棄し、チェックポイントから RAT を復元

## 4. 可視化コンポーネント

| パネル | 内容 |
|---|---|
| 構造図 (SVG) | パイプラインステージ・各ユニットの稼働状態（点灯） |
| ROB | エントリ一覧・状態（実行中 / 完了 / commit / squash） |
| レジスタファイル | 物理レジスタ・RAT マッピング・RAT差分ハイライト |
| キャッシュ | エントリ・タグ・hit/miss・ラインハイライト |
| パイプライン Gantt | 命令の実行タイミング（横軸=サイクル） |
| 統計 | IPC・命令数・分岐予測精度・キャッシュヒット率 |
| イベントログ | リネーム/発行/実行/commit/squash のログ |

## 5. 実行方法

```bash
npm install
npm run dev      # 開発サーバー (http://localhost:5173)
npm run test     # シミュレータコアのテスト
npm run build    # 本番ビルド
```

## 6. ディレクトリ構成

```
riscv_simulator/
├── README.md              ← このファイル
├── plans/
│   └── TODO.md            ← 実装タスク分解
├── package.json
├── vite.config.ts
├── tsconfig.json
├── index.html
└── src/
    ├── main.tsx           ← React エントリ
    ├── App.tsx            ← UI シェル
    ├── simulator/
    │   ├── core/
    │   │   ├── types.ts           ← 型定義（命令・状態・スナップショット）
    │   │   ├── config.ts          ← マイクロアーキテクチャ定数
    │   │   ├── assembler.ts       ← ミニAssembler（2パス・ラベル・疑似命令）
    │   │   ├── cache.ts           ← I/D キャッシュモデル（direct-mapped）
    │   │   ├── branch_predictor.ts← BTB + 2bit カウンタ
    │   │   ├── execute.ts         ← 実行ユニット（ALU演算・分岐判定）
    │   │   ├── machine.ts         ← シミュレータ本体（Tomasulo OoO エンジン）
    │   │   └── __tests__/         ← vitest（assembler / BPU / machine）
    │   └── programs/
    │       └── sample_programs.ts ← デモ用サンプルプログラム（5種）
    ├── ui/
    │   ├── useSimulation.ts       ← 再生/ステップ/速度管理フック
    │   ├── PipelineDiagram.tsx    ← SVG 構造図
    │   ├── RobView.tsx            ← ROB 表示
    │   ├── RegisterView.tsx       ← レジスタ/RAT 表示
    │   ├── CacheView.tsx          ← キャッシュ表示
    │   ├── GanttView.tsx          ← パイプライン Gantt
    │   ├── StatsView.tsx          ← 統計
    │   └── EventLog.tsx           ← イベントログ
    └── styles.css
```

## 7. 実装状況

詳細は [`plans/TODO.md`](plans/TODO.md) を参照。**全フェーズ完了済み。**

1. **フェーズ1**: プロジェクトスキャフォールド ✅
2. **フェーズ2**: コア基盤（types / config / Assembler / サンプルプログラム） ✅
3. **フェーズ3**: キャッシュ・分岐予測モデル ✅
4. **フェーズ4**: OoOエンジン本体（Tomasulo: rename/RAT/freelist → ROB → RS → 実行 → commit） ✅
5. **フェーズ5**: UIシェル（再生・一時停止・1サイクルstep・速度スライダー・プログラム選択・ソース編集） ✅
6. **フェーズ6**: 可視化コンポーネント一式（構造図SVG・ROB・レジスタ/RAT・キャッシュ・Gantt・統計・イベントログ） ✅
7. **フェーズ7**: 仕上げ（vitest 16テスト全通過・`npm run build` 成功） ✅

## 8. 使い方

1. `npm run dev` で開発サーバーを起動し、http://localhost:5173 を開く
2. サイドバーでサンプルプログラムを選択（fibonacci / dependent_chain / store_forwarding / branch_hazard / loop_unroll_demo）
3. アセンブリソースを直接編集して onBlur で再ロードも可能
4. **▶ 再生** でサイクル毎にアニメーション、**⏭ 1サイクル** で単一サイクルずつ確認
5. 速度スライダーで 1〜60 cy/s を調整
6. メイン領域で構造図・ROB・レジスタ（RAT マッピング付き）・キャッシュ・ガントチャートをリアルタイム監視

## 9. ライセンス

本体は [MIT License](LICENSE)（© 2026 tohshima）。

### サードパーティライブラリ

- **React / React DOM / Scheduler**: MIT（runtime・公開ページに同梱）
- **TypeScript**: Apache-2.0、**Vite / Vitest / Rollup** ほか: MIT / ISC / BSD（dev・ビルド時のみ使用）
- 全依存のライセンス一覧は [LICENSES.md](LICENSES.md)（自動生成）を参照

### ライセンス／脆弱性監査

```bash
npm run audit:licenses   # LICENSES.md を生成（依存ライセンス一覧）
npm run audit:vuln       # npm audit（脆弱性が 1 件でもあれば失敗）
npm run audit:all        # 両方
```

GitHub Actions のデプロイワークフローでも push ごとに `audit:all` を実行し、脆弱性が検出された場合はデプロイを停止する。

### 監査レポート（コミットごと自動生成）

`npm install` 時に git pre-commit フック（[scripts/install-hooks.mjs](scripts/install-hooks.mjs)）が自動インストールされ、**コミットのたびに**監査を実行して [reports/audit-report.md](reports/audit-report.md) を再生成・コミットに含めます。脆弱性が検出された場合はコミット自体を中断します。

```bash
npm run report            # レポートを手動生成
SKIP_AUDIT_HOOK=1 git …  # フックを一時的に無効化
```