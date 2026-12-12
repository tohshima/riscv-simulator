// ─────────────────────────────────────────────────────────────
// 実行ユニット: ALU / MUL / LD / ST / BR の演算
// ─────────────────────────────────────────────────────────────

import { ARCH } from './config';
import { Cache } from './cache';
import { Instr, InstrOp } from './types';

export interface ExecResult {
  /** 演算結果（rd に書き込む値。ST の場合は 0） */
  value: number;
  /** 分岐命令: 実際には taken か */
  branchTaken?: boolean;
  /** 分岐命令: 実際のターゲット */
  branchTarget?: number;
  /** メモリアクセスで消費したサイクル */
  cycles: number;
  /** キャッシュヒットか */
  cacheHit: boolean;
  /** ストアの場合: 書き込みアドレスと値 */
  storeAddr?: number;
  storeValue?: number;
}

/**
 * 命令を実行し、結果を返す。
 * rs1Val / rs2Val は呼び出し側（machine.ts）が物理レジスタから解決して渡す。
 */
export function execute(instr: Instr, rs1Val: number, rs2Val: number, cache: Cache, cycle: number): ExecResult {
  const { op, imm, rd, rs1, rs2 } = instr;

  // 32bit 符号付き整数として演算
  const a = rs1Val | 0;
  const b = rs2Val | 0;
  const i = imm | 0;

  switch (op) {
    // ── R-type ALU ──
    case InstrOp.ADD: return { value: a + b, cycles: ARCH.LAT_ALU, cacheHit: true };
    case InstrOp.SUB: return { value: a - b, cycles: ARCH.LAT_ALU, cacheHit: true };
    case InstrOp.AND: return { value: a & b, cycles: ARCH.LAT_ALU, cacheHit: true };
    case InstrOp.OR: return { value: a | b, cycles: ARCH.LAT_ALU, cacheHit: true };
    case InstrOp.XOR: return { value: a ^ b, cycles: ARCH.LAT_ALU, cacheHit: true };
    case InstrOp.SLT: return { value: a < b ? 1 : 0, cycles: ARCH.LAT_ALU, cacheHit: true };
    case InstrOp.SLTU: return { value: (a >>> 0) < (b >>> 0) ? 1 : 0, cycles: ARCH.LAT_ALU, cacheHit: true };
    case InstrOp.SLL: return { value: a << (b & 31), cycles: ARCH.LAT_ALU, cacheHit: true };
    case InstrOp.SRL: return { value: a >>> (b & 31), cycles: ARCH.LAT_ALU, cacheHit: true };
    case InstrOp.SRA: return { value: a >> (b & 31), cycles: ARCH.LAT_ALU, cacheHit: true };

    // ── I-type ALU ──
    case InstrOp.ADDI: return { value: a + i, cycles: ARCH.LAT_ALU, cacheHit: true };
    case InstrOp.ANDI: return { value: a & i, cycles: ARCH.LAT_ALU, cacheHit: true };
    case InstrOp.ORI: return { value: a | i, cycles: ARCH.LAT_ALU, cacheHit: true };
    case InstrOp.XORI: return { value: a ^ i, cycles: ARCH.LAT_ALU, cacheHit: true };
    case InstrOp.SLTI: return { value: a < i ? 1 : 0, cycles: ARCH.LAT_ALU, cacheHit: true };
    case InstrOp.SLTIU: return { value: (a >>> 0) < (i >>> 0) ? 1 : 0, cycles: ARCH.LAT_ALU, cacheHit: true };
    case InstrOp.SLLI: return { value: a << (i & 31), cycles: ARCH.LAT_ALU, cacheHit: true };
    case InstrOp.SRLI: return { value: a >>> (i & 31), cycles: ARCH.LAT_ALU, cacheHit: true };
    case InstrOp.SRAI: return { value: a >> (i & 31), cycles: ARCH.LAT_ALU, cacheHit: true };

    // ── M拡張 ──
    case InstrOp.MUL: return { value: Math.imul(a, b), cycles: ARCH.LAT_MUL, cacheHit: true };
    case InstrOp.MULH: {
      // 上位32bit: BigInt で正確に計算
      const product = BigInt(a) * BigInt(b);
      return { value: Number(product >> 32n) | 0, cycles: ARCH.LAT_MUL, cacheHit: true };
    }
    case InstrOp.DIV: return { value: b === 0 ? -1 : (a / b) | 0, cycles: ARCH.LAT_MUL, cacheHit: true };
    case InstrOp.REM: return { value: b === 0 ? a : (a % b) | 0, cycles: ARCH.LAT_MUL, cacheHit: true };

    // ── メモリアクセス ──
    case InstrOp.LW: {
      const addr = a + i;
      const result = cache.access(addr, 'LOAD', cycle);
      let value = result.value;
      // サイン拡張（LW は32bitそのまま）
      return { value, cycles: result.cycles, cacheHit: result.hit };
    }
    case InstrOp.LH: {
      const addr = a + i;
      const result = cache.access(addr, 'LOAD', cycle);
      // 下位16bit を符号拡張
      const value = (result.value << 16) >> 16;
      return { value, cycles: result.cycles, cacheHit: result.hit };
    }
    case InstrOp.LB: {
      const addr = a + i;
      const result = cache.access(addr, 'LOAD', cycle);
      // 下位8bit を符号拡張
      const value = (result.value << 24) >> 24;
      return { value, cycles: result.cycles, cacheHit: result.hit };
    }
    case InstrOp.LBU: {
      const addr = a + i;
      const result = cache.access(addr, 'LOAD', cycle);
      // 下位8bit ゼロ拡張
      const value = result.value & 0xff;
      return { value, cycles: result.cycles, cacheHit: result.hit };
    }

    case InstrOp.SW: {
      const addr = a + i;
      cache.access(addr, 'STORE', cycle); // hit/miss 確認のみ
      cache.addStoreBuffer(addr, b, cycle); // フォワーディング用
      return {
        value: 0,
        cycles: ARCH.LAT_STORE,
        cacheHit: true,
        storeAddr: addr,
        storeValue: b,
      };
    }
    case InstrOp.SH: {
      const addr = a + i;
      cache.access(addr, 'STORE', cycle);
      cache.addStoreBuffer(addr, b & 0xffff, cycle);
      return {
        value: 0,
        cycles: ARCH.LAT_STORE,
        cacheHit: true,
        storeAddr: addr,
        storeValue: b & 0xffff,
      };
    }
    case InstrOp.SB: {
      const addr = a + i;
      cache.access(addr, 'STORE', cycle);
      cache.addStoreBuffer(addr, b & 0xff, cycle);
      return {
        value: 0,
        cycles: ARCH.LAT_STORE,
        cacheHit: true,
        storeAddr: addr,
        storeValue: b & 0xff,
      };
    }

    // ── 分岐 ──
    case InstrOp.BEQ: {
      const taken = a === b;
      return { value: 0, cycles: ARCH.LAT_BRANCH, cacheHit: true, branchTaken: taken, branchTarget: taken ? instr.target : instr.pc + 4 };
    }
    case InstrOp.BNE: {
      const taken = a !== b;
      return { value: 0, cycles: ARCH.LAT_BRANCH, cacheHit: true, branchTaken: taken, branchTarget: taken ? instr.target : instr.pc + 4 };
    }
    case InstrOp.BLT: {
      const taken = a < b;
      return { value: 0, cycles: ARCH.LAT_BRANCH, cacheHit: true, branchTaken: taken, branchTarget: taken ? instr.target : instr.pc + 4 };
    }
    case InstrOp.BGE: {
      const taken = a >= b;
      return { value: 0, cycles: ARCH.LAT_BRANCH, cacheHit: true, branchTaken: taken, branchTarget: taken ? instr.target : instr.pc + 4 };
    }
    case InstrOp.BLTU: {
      const taken = (a >>> 0) < (b >>> 0);
      return { value: 0, cycles: ARCH.LAT_BRANCH, cacheHit: true, branchTaken: taken, branchTarget: taken ? instr.target : instr.pc + 4 };
    }
    case InstrOp.BGEU: {
      const taken = (a >>> 0) >= (b >>> 0);
      return { value: 0, cycles: ARCH.LAT_BRANCH, cacheHit: true, branchTaken: taken, branchTarget: taken ? instr.target : instr.pc + 4 };
    }

    // ── ジャンプ ──
    case InstrOp.JAL: {
      // rd に PC+4 を書き込む
      return { value: instr.pc + 4, cycles: 1, cacheHit: true };
    }
    case InstrOp.JALR: {
      // ターゲット = (rs1 + imm) & ~1
      const target = (a + i) & ~1;
      return { value: instr.pc + 4, cycles: 1, cacheHit: true, branchTaken: true, branchTarget: target };
    }

    // ── アップパー_IMM ──
    case InstrOp.LUI: {
      return { value: imm << 12, cycles: ARCH.LAT_ALU, cacheHit: true };
    }
    case InstrOp.AUIPC: {
      return { value: (instr.pc + (imm << 12)) | 0, cycles: ARCH.LAT_ALU, cacheHit: true };
    }

    default:
      throw new Error(`未対応の命令: ${op}`);
  }
}