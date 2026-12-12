# 実装 TODO

## フェーズ1: プロジェクトスキャフォールド

- [x] `package.json` — 依存: react, react-dom, typescript, vite, vitest, @vitejs/plugin-react
- [x] `vite.config.ts` — React プラグイン
- [x] `tsconfig.json` — strict, ES2022, bundler モジュール解決
- [x] `index.html` — エントリポイント
- [x] `src/main.tsx` — React マウント
- [x] `src/styles.css` — 基本スタイル（ダークテーマ想定）
- [x] `.gitignore` — node_modules, dist

## フェーズ2: コア基盤

### 2.1 型定義 (`src/simulator/core/types.ts`)

- [x] `InstrOp` — 命令種別（ADD/SUB/LW/SW/BEQ/BNE/JAL/JALR/LUI/AUIPC/AND/OR/XOR/SLT/SLTU/SLL/SRL/SRA/SRAI/MUL/MULH/DIV/REM など）
- [x] `Instr` — デコード済み命令（op, rd, rs1, rs2, imm, pc, isBranch, isJump, isLoad, isStore, isMul）
- [x] `SimTraceSnapshot` — 1サイクル分の状態スナップショット（UIが消費する形）
- [x] `RobEntry` — ROB エントリ（物理先, 論理先, 完了ビット, 命令参照, 分岐予測情報）
- [x] `RsEntry` — Reservation Station エントリ
- [x] `PhysRegState` — 物理レジスタ状態（値, 書き込み元命令, 有効）
- [x] `CacheLine` — キャッシュライン
- [x] `BranchPredictorState` — BTB + 2bit カウンタ状態
- [x] `EventType` — イベント種別（RENAME/DISPATCH/ISSUE/EXEC/WB/COMMIT/SQUASH/CACHE_HIT/CACHE_MISS/BRANCH_PRED/BRANCH_MISPRED）
- [x] `SimEvent` — タイムラインイベント

### 2.2 設定 (`src/simulator/core/config.ts`)

- [x] マイクロアーキテクチャ定数（物理レジスタ数32、ROBサイズ16、RSサイズ、キャッシュエントリ数、レイテンシ）

### 2.3 ミニAssembler (`src/simulator/core/assembler.ts`)

- [x] アセンブリテキスト → 命令リスト変換
- [x] ラベル解決（2パス: ラベル収集 → オフセット計算）
- [x] 疑似命令: `li` (load immediate), `mv`, `nop`, `j`
- [x] 16進リテラル（0x...）対応
- [x] 対応命令: RISC-V RV32I サブセット + M拡張一部

### 2.4 デコーダ (`src/simulator/core/decoder.ts`)

- [x] 命令エンコーディング → `Instr` 構造体
- [x] RV32I 全形式（R/I/S/B/U/J）デコード

### 2.5 サンプルプログラム (`src/simulator/programs/sample_programs.ts`)

- [x] `fibonacci` — 分岐ループ（分岐予測見せ）
- [x] `dependent_chain` — LOAD 依存チェーン（OoO 待ったなし）
- [x] `store_forwarding` — ストア→ロード フォワーディング
- [x] `branch_hazard` — 分岐ハザード（予測誤り → squash 見せ）

## フェーズ3: キャッシュ・分岐予測モデル

### 3.1 キャッシュ (`src/simulator/core/cache.ts`)

- [x] direct-mapped キャッシュ（8エントリ、I/D 共通）
- [x] `access(addr)` — hit/miss 判定、ペナルティサイクル数返却
- [x] ストアフォワーディング（Store Buffer 経由）
- [x] 統計（hit/miss カウント）

### 3.2 分岐予測 (`src/simulator/core/branch_predictor.ts`)

- [x] BTB（分岐先キャッシュ）
- [x] 2bit 飽和カウンタ（00=強いnot taken, 11=強いtaken）
- [x] `predict(pc)` — 予測（taken + 先）
- [x] `update(pc, actualTaken, actualTarget)` — 更新

## フェーズ4: OoOエンジン

### 4.1 物理レジスタ (`src/simulator/core/physical_regs.ts`)

- [x] 32物理レジスタ配列
- [x] フリーリスト（ビットマスク）
- [x] `alloc()` / `free(pr)` / `read(pr)` / `write(pr, val)`

### 4.2 ROB (`src/simulator/core/rob.ts`)

- [x] 16エントリ循环バッファ
- [x] `push(instr, physDst)` — 予約
- [x] `markDone(idx)` — 実行完了マーク
- [x] `commitHead()` — 先頭コミット（完了 & 順序通りなら）
- [x] `squashAfter(pc)` — 分岐誤予測時のロールバック
- [x] RAT チェックポイント保存/復元

### 4.3 Reservation Station (`src/simulator/core/reservation_station.ts`)

- [x] RS エントリ（ALU/LD/ST/BR 別）
- [x] `insert(instr, physDst, physRs1, physRs2)`
- [x] `wakeUp(tag)` — CDB から wake-up
- [x] `selectReady()` — 発行可能エントリ選択

### 4.4 スケジューラ (`src/simulator/core/scheduler.ts`)

- [x] ディスパッチ（rename → RS投入）
- [x] 発行（RS → execute）
- [x] CDB バス管理（wake-up 配信）

### 4.5 実行 (`src/simulator/core/execute.ts`)

- [x] ALU 演算（ADD/SUB/AND/OR/XOR/SLT/SLTU/SLL/SRL/SRA）
- [x] MUL 演算
- [x] Load/Store（キャッシュ経由）
- [x] 分岐判定（actualTaken 算出）

### 4.6 コミット (`src/simulator/core/commit.ts`)

- [x] ROB 先頭から順序コミット
- [x] アーキテクチャレジスタへの書き戻し
- [x] 物理レジスタ解放

### 4.7 シミュレータ本体 (`src/simulator/core/machine.ts`)

- [x] `step()` — 1サイクル分の状態遷移（fetch → rename → dispatch → issue → execute → commit）
- [x] `run(maxCycles)` — 実行ループ
- [x] `snapshot()` — 可視化用スナップショット生成
- [x] 分岐誤予測検出 → squash → 再開

### 4.8 スモークテスト (`src/simulator/_smoke.mjs`)

- [x] `node src/simulator/_smoke.mjs` で全サンプルプログラムがハングせず完走することを確認
- [x] 各サンプルの expect 値（最終レジスタ値）を検証

## フェーズ5: UIシェル

### 5.1 `src/ui/useSimulation.ts`

- [x] シミュレータインスタンス管理
- [x] `play() / pause() / step() / reset()`
- [x] 速度スライダー（1x ~ 1000x）
- [x] タイムラインシーク（過去スナップショット巻き戻し）

### 5.2 `src/App.tsx`

- [x] レイアウト（左: コントロール+プログラム選択 / 右: 可視化グリッド）
- [x] プログラム選択ドロップダウン
- [x] プレイヤーコントロール（再生/一時/ステップ/リセット/速度）

## フェーズ6: 可視化コンポーネント

### 6.1 `src/ui/PipelineDiagram.tsx` — 構造図 SVG

- [x] パイプラインステージ（Fetch, Decode, Rename, Dispatch, Issue, Execute, Commit）
- [x] 各ユニット（ALU×2, LD/ST, MUL, BR）の稼働点灯
- [x] CDB バス表示

### 6.2 `src/ui/RobView.tsx` — ROB 表示

- [x] エントリスライス（色分け: 実行中/完了/コミット済み/squash）
- [x] 先頭ポインタ

### 6.3 `src/ui/RegisterView.tsx` — レジスタ/RAT

- [x] 物理レジスタ 32 個グリッド
- [x] RAT マッピング表示（アーキ → 物理）
- [x] 変更差分ハイライト

### 6.4 `src/ui/CacheView.tsx` — キャッシュ

- [x] エントリ 8 個（タグ・有効ビット・hit/miss）
- [x] アクセスタイプ（Load/Store）表示

### 6.5 `src/ui/GanttView.tsx` — パイプライン Gantt

- [x] 横軸=サイクル、縦軸=命令
- [x] 各命令のステージ色分け
- [x] 分岐誤予測ライン（赤）

### 6.6 `src/ui/StatsView.tsx` — 統計

- [x] IPC, 命令数, サイクル数
- [x] 分岐予測精度（正答率）
- [x] キャッシュヒット率

### 6.7 `src/ui/EventLog.tsx` — イベントログ

- [x] タイムライン順イベント一覧
- [x] 自動スクロール
- [x] 色分け（squash=赤, commit=緑, cache miss=黄）

## フェーズ7: 仕上げ

- [x] `npm run test` 全通過
- [x] `npm run build` 成功
- [x] `npm run dev` でブラウザ確認
- [x] README 最終更新（スクリーンショット等）