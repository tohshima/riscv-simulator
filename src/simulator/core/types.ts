// ─────────────────────────────────────────────────────────────
// 型定義: 命令 / 状態 / スナップショット
// シミュレータコアはDOM非依存。UIはSimSnapshotを消費する。
// ─────────────────────────────────────────────────────────────

/** 命令種別（RV32I サブセット + M拡張一部 + 疑似命令） */
export enum InstrOp {
  // R-type ALU
  ADD = 'ADD',
  SUB = 'SUB',
  AND = 'AND',
  OR = 'OR',
  XOR = 'XOR',
  SLT = 'SLT',
  SLTU = 'SLTU',
  SLL = 'SLL',
  SRL = 'SRL',
  SRA = 'SRA',
  // I-type ALU (即値)
  ADDI = 'ADDI',
  ANDI = 'ANDI',
  ORI = 'ORI',
  XORI = 'XORI',
  SLTI = 'SLTI',
  SLTIU = 'SLTIU',
  SLLI = 'SLLI',
  SRLI = 'SRLI',
  SRAI = 'SRAI',
  // M拡張
  MUL = 'MUL',
  MULH = 'MULH',
  DIV = 'DIV',
  REM = 'REM',
  // メモリアクセス
  LW = 'LW',
  LH = 'LH',
  LB = 'LB',
  LBU = 'LBU',
  LBUI = 'LBUI',
  SW = 'SW',
  SH = 'SH',
  SB = 'SB',
  // 分岐・ジャンプ
  BEQ = 'BEQ',
  BNE = 'BNE',
  BLT = 'BLT',
  BGE = 'BGE',
  BLTU = 'BLTU',
  BGEU = 'BGEU',
  JAL = 'JAL',
  JALR = 'JALR',
  // アップパー_IMM
  LUI = 'LUI',
  AUIPC = 'AUIPC',
}

/** 実行ユニット種別 */
export type UnitType = 'ALU' | 'MUL' | 'LD' | 'ST' | 'BR';

/** デコード済み命令 */
export interface Instr {
  id: number;          // 命令ID（順不同実行の識別）
  op: InstrOp;
  pc: number;
  rd: number | null;   // 宛先レジスタ番号 (0-31)
  rs1: number | null;
  rs2: number | null;
  imm: number;         // 即値（符号拡張済み）
  /** 分岐ターゲット（ラベル解決済み絶対PC。未解決は pc + imm） */
  target: number;
  isBranch: boolean;
  isJump: boolean;
  isLoad: boolean;
  isStore: boolean;
  isMul: boolean;
  /** この命令が実行するユニット種別 */
  unit: UnitType;
  /** アセンブリ原文（表示用） */
  text: string;
}

// ── ROB ─────────────────────────────────────────────────────

export type RobStatus = 'exec' | 'done' | 'committed' | 'squashed';

export interface RobEntry {
  instr: Instr;
  physDst: number | null;  // 物理宛先レジスタ（rd がある場合）
  status: RobStatus;
  result: number | null;   // 実行結果（done 以降）
  /** 分岐命令: 予測 === 实际 か */
  branchPredicted?: boolean;
  branchActual?: boolean;
  /** スコアボート済み（squash で無効化） */
  valid: boolean;
}

// ── Reservation Station ─────────────────────────────────────

export type RsStatus = 'waiting' | 'ready' | 'issued';

export interface RsEntry {
  instr: Instr;
  unit: UnitType;
  physDst: number | null;
  physRs1: number | null;
  physRs2: number | null;
  /** 即値オペランド（READY の条件を満たすため） */
  imm1Ready: boolean;
  imm2Ready: boolean;
  status: RsStatus;
  robIdx: number;      // 対応するROBエントリ
  instrId: number;     // 命令ID
}

// ── 物理レジスタ ─────────────────────────────────────────────

export interface PhysRegInfo {
  value: number;
  /** 書き込み元の命令ID（可視化用） */
  writerId: number | null;
  /** 命令がまだ完了していない場合 true（RAT参照で待ったなし表示） */
  pending: boolean;
}

// ── キャッシュ ───────────────────────────────────────────────

export interface CacheLine {
  valid: boolean;
  tag: number;
  /** 4ワード分（16バイトライン）のデータ */
  data: number[];
  /** 最終更新サイクル（可視化用） */
  lastCycle: number;
}

export type CacheAccessType = 'IFETCH' | 'LOAD' | 'STORE';

export interface CacheAccessResult {
  hit: boolean;
  lineIdx: number;
  /** 消費サイクル（missならペナルティ込み） */
  cycles: number;
  address: number;
  value: number;   // LOAD の場合の読み出し値
}

// ── 分岐予測 ─────────────────────────────────────────────────

/** 2bit飽和カウンタ: 0=strongly not taken, 3=strongly taken */
export type SaturatingCounter = 0 | 1 | 2 | 3;

export interface BranchPredictorState {
  /** pc -> { target, counter } */
  btb: Map<number, { target: number; counter: SaturatingCounter }>;
  totalPredicts: number;
  correctPredicts: number;
}

// ── イベントログ ─────────────────────────────────────────────

export type EventType =
  | 'FETCH'
  | 'RENAME'
  | 'DISPATCH'
  | 'ISSUE'
  | 'EXECUTE'
  | 'WRITEBACK'
  | 'COMMIT'
  | 'SQUASH'
  | 'CACHE_HIT'
  | 'CACHE_MISS'
  | 'BRANCH_PREDICT'
  | 'BRANCH_MISPREDICT'
  | 'HALT';

export interface SimEvent {
  cycle: number;
  type: EventType;
  /** 命令ID */
  instrId: number | null;
  message: string;
}

// ── スナップショット（UIが消費する形） ──────────────────────

export interface RatSnapshot {
  /** アーキレジスタ番号 -> 物理レジスタ番号 */
  mapping: number[];
}

export interface PipelineStageActivity {
  stage: string;
  /** 命令ID（0 = 空） */
  instrId: number | null;
  /** 表示用ラベル */
  label: string;
  busy: boolean;
  /** Fetch: I-Cache ミス・ペナルティ中（命令供給停止） */
  stall?: boolean;
  /** Fetch: 直近の I-Cache 結果（hit/null=未アクセス） */
  ifetchHit?: boolean | null;
}

export interface UnitActivity {
  unit: UnitType;
  /** スロット番号（ALU は 0/1 の 2 スロット） */
  slot: number;
  /** 実行中の命令ID */
  instrId: number | null;
  label: string;
  busy: boolean;
}

export interface SimStats {
  cycle: number;
  retiredInstrs: number;
  issuedInstrs: number;
  executedInstrs: number;
  ipc: number;
  branchPredicts: number;
  branchCorrect: number;
  branchAccuracy: number;
  cacheAccesses: number;
  cacheHits: number;
  cacheHitRate: number;
  icacheMisses: number;
  dcacheMisses: number;
}

export interface SimSnapshot {
  cycle: number;
  halted: boolean;

  // レジスタ
  archRegs: number[];              // x0-x31（アーキテクチャ状態）
  physRegs: PhysRegInfo[];         // 物理レジスタ
  rat: RatSnapshot;                // 論理→物理マッピング
  freelist: number[];              // 空き物理レジスタ番号

  // ROB
  rob: (RobEntry | null)[];
  robHead: number;
  robTail: number;

  // Reservation Station
  rs: RsEntry[];

  // キャッシュ
  icacheLines: CacheLine[];
  dcacheLines: CacheLine[];
  lastCacheAccesses: {
    icache: CacheAccessResult | null;
    dcache: CacheAccessResult | null;
  };

  // 分岐予測
  branchPredictor: {
    btb: Array<{ pc: number; target: number; counter: SaturatingCounter }>;
    total: number;
    correct: number;
  };

  // パイプライン可視化
  pipelineStages: PipelineStageActivity[];
  units: UnitActivity[];

  /** 今サイクルで各ステージが「実際に処理した」命令（ステージ並列動作の証拠） */
  cycleActivity: {
    fetch: Instr[];
    rename: Instr[];
    dispatch: Instr[];
    issue: Instr[];
    execute: Instr[];
    commit: Instr[];
  };

  // 統計・イベント
  stats: SimStats;
  events: SimEvent[];

  // プログラム情報
  program: {
    name: string;
    instrs: Instr[];
    pc: number;
    /** 現在実行中の命令のテキスト */
    currentInstrText: string;
  };
}