// ─────────────────────────────────────────────────────────────
// マイクロアーキテクチャ設定（定数）
// ─────────────────────────────────────────────────────────────

export const ARCH = {
  // レジスタ
  NUM_ARCH_REGS: 32,
  NUM_PHYS_REGS: 64,

  // ROB
  ROB_SIZE: 16,

  // Reservation Station
  RS_ALU_SIZE: 4,
  RS_MUL_SIZE: 2,
  RS_LD_SIZE: 2,
  RS_ST_SIZE: 2,
  RS_BR_SIZE: 2,

  // キャッシュ（direct-mapped, I/D 統合）
  CACHE_LINES: 8,
  CACHE_WORD_SIZE: 4,      // 1ワード = 4バイト
  CACHE_WORDS_PER_LINE: 4, // 1ライン = 16バイト = 命令4本分
  CACHE_HIT_CYCLES: 1,
  CACHE_MISS_PENALTY: 8,

  // フェッチ幅（スーパースカラ）: 1サイクルに最大2命令を供給
  FETCH_WIDTH: 2,
  // I-Cache ミス時のペナルティ（命令ラインの補充サイクル）
  IFETCH_MISS_PENALTY: 3,
  // 命令ラインのサイズ（ワード数）。1ライン = 命令4本分。
  // I-Cache は命令の順次フェッチに特化しているため、
  // 1ラインに複数命令を収める（フェッチ幅2なら2サイクルで1ライン供給）
  IFETCH_WORDS_PER_LINE: 8,

  // 実行レイテンシ（サイクル数）
  LAT_ALU: 1,
  LAT_MUL: 3,
  // ロード: issue 時キャッシュアクセス（ヒット1 / ミス9）+ レジスタ書き込み
  LAT_LOAD: 2,
  // ストア: D-Cache アクセス（ヒット1 / ミス9）を伴うためロードと同程度。
  // ストア値は issue 時点で物理レジスタから解決して保持するため、
  // レイテンシが短くても値の正確性は保たれる
  LAT_STORE: 2,
  LAT_BRANCH: 1,

  // パイプライン可視化用ステージ名
  STAGES: ['Fetch', 'Decode', 'Rename', 'Dispatch', 'Issue', 'Execute', 'Commit'],

  // メモリ
  MEM_SIZE: 1024, // 1024ワード = 4KB

  // フリーリスト初期値
  FREE_LIST_START: 32, // 物理レジスタ32〜63をフリーリストに（アーキ32は固定割当）
} as const;

/** キャッシュアドレス → ラインインデックス（データ側: 4ワード/ライン） */
export function cacheIndex(addr: number): number {
  return (addr >>> 2) % ARCH.CACHE_LINES;
}

/** キャッシュアドレス → タグ（データ側） */
export function cacheTag(addr: number): number {
  return (addr >>> 2) >>> Math.log2(ARCH.CACHE_LINES);
}

/** 命令フェッチアドレス → I-Cache ラインインデックス（8ワード/ライン） */
export function ifetchIndex(addr: number): number {
  return (addr >>> 5) % ARCH.CACHE_LINES;
}

/** 命令フェッチアドレス → I-Cache タグ（32バイト境界でタグ付け） */
export function ifetchTag(addr: number): number {
  return (addr >>> 5) >>> Math.log2(ARCH.CACHE_LINES);
}