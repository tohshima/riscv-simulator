// ─────────────────────────────────────────────────────────────
// ミニAssembler: アセンブリテキスト → Instr リスト
// 2パス方式: ラベル収集 → 命令変換
// ─────────────────────────────────────────────────────────────

import { Instr, InstrOp, UnitType } from './types';

// ── 演算 → ユニット種別のマッピング ─────────────────────────

function unitForOp(op: InstrOp): UnitType {
  switch (op) {
    case InstrOp.MUL:
    case InstrOp.MULH:
    case InstrOp.DIV:
    case InstrOp.REM:
      return 'MUL';
    case InstrOp.LW:
    case InstrOp.LH:
    case InstrOp.LB:
    case InstrOp.LBU:
      return 'LD';
    case InstrOp.SW:
    case InstrOp.SH:
    case InstrOp.SB:
      return 'ST';
    case InstrOp.BEQ:
    case InstrOp.BNE:
    case InstrOp.BLT:
    case InstrOp.BGE:
    case InstrOp.BLTU:
    case InstrOp.BGEU:
      return 'BR';
    default:
      return 'ALU';
  }
}

const BRANCH_OPS = new Set<InstrOp>([
  InstrOp.BEQ, InstrOp.BNE, InstrOp.BLT, InstrOp.BGE, InstrOp.BLTU, InstrOp.BGEU,
]);

const LOAD_OPS = new Set<InstrOp>([
  InstrOp.LW, InstrOp.LH, InstrOp.LB, InstrOp.LBU,
]);

const STORE_OPS = new Set<InstrOp>([
  InstrOp.SW, InstrOp.SH, InstrOp.SB,
]);

const JUMP_OPS = new Set<InstrOp>([
  InstrOp.JAL, InstrOp.JALR,
]);

const MUL_OPS = new Set<InstrOp>([
  InstrOp.MUL, InstrOp.MULH, InstrOp.DIV, InstrOp.REM,
]);

// ── レジスタ名 → 番号 ───────────────────────────────────────

const REG_ALIASES: Record<string, number> = {
  zero: 0, ra: 1, sp: 2, gp: 3, tp: 4,
  t0: 5, t1: 6, t2: 7, s0: 8, fp: 8, s1: 9,
  a0: 10, a1: 11, a2: 12, a3: 13, a4: 14, a5: 15,
  a6: 16, a7: 17,
  s2: 18, s3: 19, s4: 20, s5: 21, s6: 22, s7: 23, s8: 24, s9: 25, s10: 26, s11: 27,
  t3: 28, t4: 29, t5: 30, t6: 31,
};

function regNum(name: string): number {
  const lower = name.toLowerCase();
  if (REG_ALIASES[lower] !== undefined) return REG_ALIASES[lower];
  const m = lower.match(/^x(\d+)$/);
  if (m) return parseInt(m[1], 10);
  throw new Error(`不明なレジスタ: ${name}`);
}

// ── 即値パース ──────────────────────────────────────────────

function parseImm(s: string): number {
  const t = s.trim();
  if (t.startsWith('-0x') || t.startsWith('-0X')) return -parseInt(t.slice(1), 16);
  if (t.startsWith('0x') || t.startsWith('0X')) return parseInt(t.slice(2), 16);
  if (t.startsWith('-')) return -parseInt(t.slice(1), 10);
  return parseInt(t, 10);
}

// ── 1行のパース結果 ─────────────────────────────────────────

interface ParsedLine {
  op: InstrOp;
  rd: number | null;
  rs1: number | null;
  rs2: number | null;
  imm: number;
  /** ラベル参照（後で解決） */
  immLabel: string | null;
  text: string;
}

// ── 1行を命令にパース ───────────────────────────────────────

function parseLine(raw: string): ParsedLine | null {
  // コメント除去
  const commentIdx = raw.search(/[;#]/);
  const line = (commentIdx >= 0 ? raw.slice(0, commentIdx) : raw).trim();
  if (!line) return null;

  const tokens = line.split(/[\s,]+/).filter(Boolean);
  const mnemonic = tokens[0].toUpperCase();

  // ラベル検出: "label:" を先頭に持つ行
  let offset = 0;
  if (tokens[0].endsWith(':')) {
    offset = 1;
    // "label: instr ..." の形か "label:" 単独か
    if (tokens.length === 1) return null; // ラベル定義のみ
  }

  const mnemonicTok = tokens[offset].toUpperCase();
  const args = tokens.slice(offset + 1);

  // ── 疑似命令 ──
  if (mnemonicTok === 'NOP') {
    return { op: InstrOp.ADDI, rd: 0, rs1: 0, rs2: null, imm: 0, immLabel: null, text: 'nop' };
  }
  if (mnemonicTok === 'LI') {
    // li rd, imm → addi rd, x0, imm
    const rd = regNum(args[0]);
    const imm = parseImm(args[1]);
    return { op: InstrOp.ADDI, rd, rs1: 0, rs2: null, imm, immLabel: null, text: `li ${args[0]}, ${args[1]}` };
  }
  if (mnemonicTok === 'MV') {
    // mv rd, rs → addi rd, rs, 0
    const rd = regNum(args[0]);
    const rs = regNum(args[1]);
    return { op: InstrOp.ADDI, rd, rs1: rs, rs2: null, imm: 0, immLabel: null, text: `mv ${args[0]}, ${args[1]}` };
  }
  if (mnemonicTok === 'J') {
    // j label → jal x0, label
    const target = args[0];
    return { op: InstrOp.JAL, rd: 0, rs1: null, rs2: null, imm: 0, immLabel: target, text: `j ${target}` };
  }
  if (mnemonicTok === 'CALL') {
    // call label → jal ra, label
    const target = args[0];
    return { op: InstrOp.JAL, rd: 1, rs1: null, rs2: null, imm: 0, immLabel: target, text: `call ${target}` };
  }
  if (mnemonicTok === 'RET') {
    // ret → jalr x0, x1(ra), 0
    return { op: InstrOp.JALR, rd: 0, rs1: 1, rs2: null, imm: 0, immLabel: null, text: 'ret' };
  }

  // ── R-type / I-type / S-type / B-type / U-type / J-type ──
  const opMap: Record<string, InstrOp> = {
    ADD: InstrOp.ADD, SUB: InstrOp.SUB, AND: InstrOp.AND, OR: InstrOp.OR,
    XOR: InstrOp.XOR, SLT: InstrOp.SLT, SLTU: InstrOp.SLTU,
    SLL: InstrOp.SLL, SRL: InstrOp.SRL, SRA: InstrOp.SRA,
    ADDI: InstrOp.ADDI, ANDI: InstrOp.ANDI, ORI: InstrOp.ORI,
    XORI: InstrOp.XORI, SLTI: InstrOp.SLTI, SLTIU: InstrOp.SLTIU,
    SLLI: InstrOp.SLLI, SRLI: InstrOp.SRLI, SRAI: InstrOp.SRAI,
    MUL: InstrOp.MUL, MULH: InstrOp.MULH, DIV: InstrOp.DIV, REM: InstrOp.REM,
    LW: InstrOp.LW, LH: InstrOp.LH, LB: InstrOp.LB, LBU: InstrOp.LBU, LBUI: InstrOp.LBUI,
    SW: InstrOp.SW, SH: InstrOp.SH, SB: InstrOp.SB,
    BEQ: InstrOp.BEQ, BNE: InstrOp.BNE, BLT: InstrOp.BLT,
    BGE: InstrOp.BGE, BLTU: InstrOp.BLTU, BGEU: InstrOp.BGEU,
    JAL: InstrOp.JAL, JALR: InstrOp.JALR,
    LUI: InstrOp.LUI, AUIPC: InstrOp.AUIPC,
  };

  const op = opMap[mnemonicTok];
  if (op === undefined) {
    throw new Error(`不明な命令: ${mnemonicTok} (${raw})`);
  }

  // 引数を命令種別ごとに解釈
  let rd: number | null = null;
  let rs1: number | null = null;
  let rs2: number | null = null;
  let imm = 0;
  let immLabel: string | null = null;

  if (BRANCH_OPS.has(op)) {
    // BEQ rs1, rs2, label
    rs1 = regNum(args[0]);
    rs2 = regNum(args[1]);
    if (args[2].match(/^-?\d+$/)) {
      imm = parseImm(args[2]);
    } else {
      immLabel = args[2];
    }
  } else if (LOAD_OPS.has(op)) {
    // LW rd, imm(rs1)
    rd = regNum(args[0]);
    const memArg = args[1];
    const memMatch = memArg.match(/^(.+?)\(([^)]+)\)$/);
    if (memMatch) {
      imm = memMatch[1] === '0' ? 0 : parseImm(memMatch[1]);
      rs1 = regNum(memMatch[2]);
    } else {
      throw new Error(`不正なメモリアクセス形式: ${memArg}`);
    }
  } else if (STORE_OPS.has(op)) {
    // SW rs2, imm(rs1)
    rs2 = regNum(args[0]);
    const memArg = args[1];
    const memMatch = memArg.match(/^(.+?)\(([^)]+)\)$/);
    if (memMatch) {
      imm = memMatch[1] === '0' ? 0 : parseImm(memMatch[1]);
      rs1 = regNum(memMatch[2]);
    } else {
      throw new Error(`不正なストア形式: ${memArg}`);
    }
  } else if (op === InstrOp.JAL) {
    // JAL rd, label
    rd = regNum(args[0]);
    if (args[1].match(/^-?\d+$/)) {
      imm = parseImm(args[1]);
    } else {
      immLabel = args[1];
    }
  } else if (op === InstrOp.JALR) {
    // JALR rd, rs1, imm
    rd = regNum(args[0]);
    rs1 = regNum(args[1]);
    imm = args.length > 2 ? parseImm(args[2]) : 0;
  } else if (op === InstrOp.LUI || op === InstrOp.AUIPC) {
    // LUI rd, imm / AUIPC rd, imm
    rd = regNum(args[0]);
    imm = parseImm(args[1]);
  } else {
    // R-type: ADD rd, rs1, rs2
    // I-type: ADDI rd, rs1, imm
    // SLLI/SRLI/SRAI: rd, rs1, shamt (immediate)
    if (MUL_OPS.has(op) || [InstrOp.ADD, InstrOp.SUB, InstrOp.AND, InstrOp.OR,
      InstrOp.XOR, InstrOp.SLT, InstrOp.SLTU, InstrOp.SLL, InstrOp.SRL, InstrOp.SRA].includes(op)) {
      // R-type
      rd = regNum(args[0]);
      rs1 = regNum(args[1]);
      rs2 = regNum(args[2]);
    } else {
      // I-type (immediate)
      rd = regNum(args[0]);
      rs1 = regNum(args[1]);
      imm = parseImm(args[2]);
    }
  }

  return { op, rd, rs1, rs2, imm, immLabel, text: line };
}

// ── アセンブリ → Instr リスト ───────────────────────────────

export interface AssembleResult {
  instrs: Instr[];
  labels: Map<string, number>;
}

/**
 * アセンブリテキストを命令リストに変換する。
 * 先頭PCは 0x80000000（RISC-V惯例のテキストセグメント先頭）。
 */
export function assemble(source: string, baseAddr = 0x80000000): AssembleResult {
  const lines = source.split('\n');

  // パス1: ラベル収集
  const labels = new Map<string, number>();
  let addr = baseAddr;
  for (const raw of lines) {
    const commentIdx = raw.search(/[;#]/);
    const line = (commentIdx >= 0 ? raw.slice(0, commentIdx) : raw).trim();
    if (!line) continue;

    // ラベル検出
    const labelMatch = line.match(/^(\w+):/);
    if (labelMatch) {
      labels.set(labelMatch[1], addr);
      // ラベルの後に命令があるか
      const rest = line.slice(labelMatch[0].length).trim();
      if (!rest) continue; // ラベルのみ行
    }
    addr += 4; // 各命令4バイト
  }

  // パス2: 命令変換
  const instrs: Instr[] = [];
  addr = baseAddr;
  for (const raw of lines) {
    const commentIdx = raw.search(/[;#]/);
    const line = (commentIdx >= 0 ? raw.slice(0, commentIdx) : raw).trim();
    if (!line) continue;

    const parsed = parseLine(line);
    if (!parsed) continue;

    // ラベル解決
    let target = addr + parsed.imm;
    if (parsed.immLabel !== null) {
      const labelAddr = labels.get(parsed.immLabel);
      if (labelAddr === undefined) {
        throw new Error(`未定義ラベル: ${parsed.immLabel}`);
      }
      target = labelAddr;
    }

    const isBranch = BRANCH_OPS.has(parsed.op);
    const isLoad = LOAD_OPS.has(parsed.op);
    const isStore = STORE_OPS.has(parsed.op);
    const isJump = JUMP_OPS.has(parsed.op);
    const isMul = MUL_OPS.has(parsed.op);

    const instr: Instr = {
      id: instrs.length,
      op: parsed.op,
      pc: addr,
      rd: parsed.rd,
      rs1: parsed.rs1,
      rs2: parsed.rs2,
      imm: parsed.imm,
      target,
      isBranch,
      isJump,
      isLoad,
      isStore,
      isMul,
      unit: unitForOp(parsed.op),
      text: parsed.text,
    };

    instrs.push(instr);
    addr += 4;
  }

  return { instrs, labels };
}