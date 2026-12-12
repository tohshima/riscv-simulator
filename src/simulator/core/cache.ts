// ─────────────────────────────────────────────────────────────
// direct-mapped キャッシュ（I/D 統合モデル）
// 命令・データはここに乗る前提。Store Buffer による
// ストア→ロードのフォワーディングもモデル化する。
// ─────────────────────────────────────────────────────────────

import { ARCH, cacheIndex, cacheTag, ifetchIndex, ifetchTag } from './config';
import { CacheAccessType, CacheAccessResult, CacheLine } from './types';

export interface CacheStats {
  accesses: number;
  hits: number;
  misses: number;
  icacheMisses: number;
  dcacheMisses: number;
}

/** ストアバッファエントリ（フォワーディング用） */
interface StoreBufferEntry {
  addr: number;
  value: number;
  cycle: number;
}

export class Cache {
  private lines: CacheLine[];
  private storeBuffer: StoreBufferEntry[] = [];
  /** IFETCH 専用ライン（命令側 8 ライン）。データアクセスと物理的に分離 */
  private ifetchLines: CacheLine[];
  private stats: CacheStats = {
    accesses: 0,
    hits: 0,
    misses: 0,
    icacheMisses: 0,
    dcacheMisses: 0,
  };

  constructor(private mem: Int32Array) {
    const makeLines = (): CacheLine[] =>
      Array.from({ length: ARCH.CACHE_LINES }, () => ({
        valid: false,
        tag: 0,
        data: new Array(ARCH.CACHE_WORDS_PER_LINE).fill(0),
        lastCycle: -1,
      }));
    // I-Cache: 命令フェッチ専用最適化 — 1ラインに IFETCH_WORDS_PER_LINE 命令分を収める
    const makeIFetchLines = (): CacheLine[] =>
      Array.from({ length: ARCH.CACHE_LINES }, () => ({
        valid: false,
        tag: 0,
        data: new Array(ARCH.IFETCH_WORDS_PER_LINE).fill(0),
        lastCycle: -1,
      }));
    this.lines = makeLines();
    this.ifetchLines = makeIFetchLines();
  }

  /**
   * キャッシュアクセス。
   * hit なら 1サイクル、miss なら MISS ペナルティサイクルを消費したことを返す。
   * LOAD はフォワーディングチェックも行う。
   */
  access(addr: number, type: CacheAccessType, cycle: number): CacheAccessResult {
    this.stats.accesses++;
    // I/D 分離: 命令フェッチは ifetchLines（8ワード/ライン）、データは lines（4ワード/ライン）
    const idx = type === 'IFETCH' ? ifetchIndex(addr) : cacheIndex(addr);
    const tag = type === 'IFETCH' ? ifetchTag(addr) : cacheTag(addr);
    const line = type === 'IFETCH' ? this.ifetchLines[idx] : this.lines[idx];
    const wordsPerLine = type === 'IFETCH' ? ARCH.IFETCH_WORDS_PER_LINE : ARCH.CACHE_WORDS_PER_LINE;

    // タグ一致チェック
    if (line.valid && line.tag === tag) {
      // HIT
      this.stats.hits++;
      if (type === 'IFETCH') {
        // 命令フェッチ: ライン内のワードを返す（addr のワードオフセット）
        const wordOff = (addr >>> 2) % wordsPerLine;
        return {
          hit: true,
          lineIdx: idx,
          cycles: ARCH.CACHE_HIT_CYCLES,
          address: addr,
          value: line.data[wordOff],
        };
      }
      if (type === 'LOAD') {
        // フォワーディングチェック: ストアバッファに新しいストアがあるか
        const fw = this.checkForwarding(addr);
        if (fw !== null) {
          return {
            hit: true,
            lineIdx: idx,
            cycles: ARCH.CACHE_HIT_CYCLES,
            address: addr,
            value: fw,
          };
        }
        const wordOff = (addr >>> 2) % ARCH.CACHE_WORDS_PER_LINE;
        return {
          hit: true,
          lineIdx: idx,
          cycles: ARCH.CACHE_HIT_CYCLES,
          address: addr,
          value: line.data[wordOff],
        };
      }
      // STORE: hit ならライン内容を返す（値は使わないが、デバッグ・可視化用）
      return {
        hit: true,
        lineIdx: idx,
        cycles: ARCH.CACHE_HIT_CYCLES,
        address: addr,
        value: line.data[(addr >>> 2) % ARCH.CACHE_WORDS_PER_LINE],
      };
      // STORE の hit はライン存在のみ確認（書き込みは commit 時）
      return {
        hit: true,
        lineIdx: idx,
        cycles: ARCH.CACHE_HIT_CYCLES,
        address: addr,
        value: 0,
      };
    }

    // MISS
    this.stats.misses++;
    if (type === 'IFETCH') this.stats.icacheMisses++;
    else this.stats.dcacheMisses++;

    // ラインをメモリからリフレッシュ（I-Cache は 8ワード/ライン、D-Cache は 4ワード/ライン）
    const baseAddr = addr & ~(wordsPerLine * ARCH.CACHE_WORD_SIZE - 1);
    for (let w = 0; w < wordsPerLine; w++) {
      const memAddr = (baseAddr >>> 2) + w;
      if (memAddr < this.mem.length) {
        line.data[w] = this.mem[memAddr];
      }
    }
    line.valid = true;
    line.tag = tag;
    line.lastCycle = cycle;

    return {
      hit: false,
      lineIdx: idx,
      cycles: ARCH.CACHE_HIT_CYCLES + ARCH.CACHE_MISS_PENALTY,
      address: addr,
      value: 0,
    };
  }

  /**
   * ストアをストアバッファに追加（フォワーディング用）。
   * commit 時にキャッシュへ反映される。
   */
  addStoreBuffer(addr: number, value: number, cycle: number): void {
    this.storeBuffer.push({ addr, value, cycle });
  }

  /**
   * 既存ストアバッファエントリの値を修正（issue 時点で解決したストア値で上書き）。
   * OoO 実行では execute 時点の物理レジスタ値が古かったり新しかったりする
   * ため、issue 時点の値で置き換える必要がある。
   */
  resetStoreBufferEntry(addr: number, value: number): void {
    const entry = this.storeBuffer.find((e) => e.addr === addr);
    if (entry !== undefined) {
      entry.value = value;
    }
  }

  /** デバッグ用: ストアバッファ内容 */
  dumpStoreBuffer(): Array<{ addr: number; value: number; cycle: number }> {
    return this.storeBuffer.map((e) => ({ ...e }));
  }

  /**
   * ストア→ロードのフォワーディングチェック。
   * 最新のストア値を返す（なければ null）。
   */
  private checkForwarding(addr: number): number | null {
    for (let i = this.storeBuffer.length - 1; i >= 0; i--) {
      if (this.storeBuffer[i].addr === addr) {
        return this.storeBuffer[i].value;
      }
    }
    return null;
  }

  /**
   * ストアを確定（commit 時）。
   * ストアバッファから該当エントリを削除し、キャッシュ/メモリに反映。
   */
  commitStore(addr: number, value: number): void {
    // ストアバッファから削除
    this.storeBuffer = this.storeBuffer.filter((e) => e.addr !== addr);

    // メモリに書き込み
    const memAddr = addr >>> 2;
    if (memAddr < this.mem.length) {
      this.mem[memAddr] = value;
    }

    // キャッシュにも反映（ヒットラインがある場合）
    const idx = cacheIndex(addr);
    const line = this.lines[idx];
    if (line.valid) {
      const wordOff = (addr >>> 2) % ARCH.CACHE_WORDS_PER_LINE;
      line.data[wordOff] = value;
    }
  }

  /** データ側キャッシュ状態（可視化用） */
  getLines(): CacheLine[] {
    return this.lines.map((l) => ({ ...l, data: [...l.data] }));
  }

  /** 命令側キャッシュ状態（可視化用） */
  getIFetchLines(): CacheLine[] {
    return this.ifetchLines.map((l) => ({ ...l, data: [...l.data] }));
  }

  getStats(): CacheStats {
    return { ...this.stats };
  }

  /** 物理メモリ直接読み出し（デバッグ・初期化用） */
  readMem(addr: number): number {
    const memAddr = addr >>> 2;
    return memAddr < this.mem.length ? this.mem[memAddr] : 0;
  }

  /** 物理メモリ直接書き込み（プログラムロード用） */
  writeMem(addr: number, value: number): void {
    const memAddr = addr >>> 2;
    if (memAddr < this.mem.length) {
      this.mem[memAddr] = value;
    }
  }
}