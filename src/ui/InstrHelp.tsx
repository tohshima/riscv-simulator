import { useState } from 'react';

// ─────────────────────────────────────────────────────────────
// RISC-V 命令ヘルプ（マウスオーバー・ツールチップ）
// ソース編集テキスト上の命令 mnemonic にホバーすると、
// 構文・説明・実行ユニットがポップオーバーで表示される。
// ─────────────────────────────────────────────────────────────

interface InstrInfo {
  /** 命令名（大文字で照合） */
  name: string;
  /** 構文 */
  syntax: string;
  /** 説明 */
  desc: string;
  /** 実行ユニット（可視化での色対応） */
  unit?: string;
}

/** assembler.ts の opMap / 疑似命令と対応する命令データベース */
const INSTR_DB: Record<string, InstrInfo> = {
  // 疑似命令
  LI: { name: 'li', syntax: 'li rd, imm', desc: '即値ロード（addi rd, x0, imm に展開）', unit: 'ALU' },
  MV: { name: 'mv', syntax: 'mv rd, rs', desc: 'レジスタ間コピー（addi rd, rs, 0 に展開）', unit: 'ALU' },
  NOP: { name: 'nop', syntax: 'nop', desc: '何もしない（addi x0, x0, 0）', unit: 'ALU' },
  J: { name: 'j', syntax: 'j label', desc: '無条件ジャンプ（jal x0, label）' },
  CALL: { name: 'call', syntax: 'call label', desc: '関数呼び出し（jal ra, label）' },
  RET: { name: 'ret', syntax: 'ret', desc: '関数から戻る（jalr x0, ra, 0）' },
  // R-type
  ADD: { name: 'add', syntax: 'add rd, rs1, rs2', desc: '加算', unit: 'ALU' },
  SUB: { name: 'sub', syntax: 'sub rd, rs1, rs2', desc: '減算', unit: 'ALU' },
  AND: { name: 'and', syntax: 'and rd, rs1, rs2', desc: '論理積', unit: 'ALU' },
  OR: { name: 'or', syntax: 'or rd, rs1, rs2', desc: '論理和', unit: 'ALU' },
  XOR: { name: 'xor', syntax: 'xor rd, rs1, rs2', desc: '排他的論理和', unit: 'ALU' },
  SLT: { name: 'slt', syntax: 'slt rd, rs1, rs2', desc: '符号付き比較 → 1 or 0', unit: 'ALU' },
  SLTU: { name: 'sltu', syntax: 'sltu rd, rs1, rs2', desc: '符号なし比較 → 1 or 0', unit: 'ALU' },
  SLL: { name: 'sll', syntax: 'sll rd, rs1, rs2', desc: '論理左シフト', unit: 'ALU' },
  SRL: { name: 'srl', syntax: 'srl rd, rs1, rs2', desc: '論理右シフト', unit: 'ALU' },
  SRA: { name: 'sra', syntax: 'sra rd, rs1, rs2', desc: '算術右シフト', unit: 'ALU' },
  // I-type
  ADDI: { name: 'addi', syntax: 'addi rd, rs, imm', desc: '加算（即値）', unit: 'ALU' },
  ANDI: { name: 'andi', syntax: 'andi rd, rs, imm', desc: '論理積（即値）', unit: 'ALU' },
  ORI: { name: 'ori', syntax: 'ori rd, rs, imm', desc: '論理和（即値）', unit: 'ALU' },
  XORI: { name: 'xori', syntax: 'xori rd, rs, imm', desc: '排他的論理和（即値）', unit: 'ALU' },
  SLTI: { name: 'slti', syntax: 'slti rd, rs, imm', desc: '符号付き即値比較 → 1 or 0', unit: 'ALU' },
  SLTIU: { name: 'sltiu', syntax: 'sltiu rd, rs, imm', desc: '符号なし即値比較 → 1 or 0', unit: 'ALU' },
  SLLI: { name: 'slli', syntax: 'slli rd, rs, shamt', desc: '論理左シフト（即値シフト量）', unit: 'ALU' },
  SRLI: { name: 'srli', syntax: 'srli rd, rs, shamt', desc: '論理右シフト（即値シフト量）', unit: 'ALU' },
  SRAI: { name: 'srai', syntax: 'srai rd, rs, shamt', desc: '算術右シフト（即値シフト量）', unit: 'ALU' },
  LUI: { name: 'lui', syntax: 'lui rd, imm', desc: '上位即値（imm << 12）', unit: 'ALU' },
  AUIPC: { name: 'auipc', syntax: 'auipc rd, imm', desc: 'PC + 上位即値', unit: 'ALU' },
  // M拡張
  MUL: { name: 'mul', syntax: 'mul rd, rs1, rs2', desc: '乗算（下位32bit）', unit: 'MUL' },
  MULH: { name: 'mulh', syntax: 'mulh rd, rs1, rs2', desc: '乗算（上位32bit）', unit: 'MUL' },
  DIV: { name: 'div', syntax: 'div rd, rs1, rs2', desc: '除算（rs2=0 なら -1）', unit: 'MUL' },
  REM: { name: 'rem', syntax: 'rem rd, rs1, rs2', desc: '剰余（rs2=0 なら rs1）', unit: 'MUL' },
  // メモリアクセス
  LW: { name: 'lw', syntax: 'lw rd, imm(rs1)', desc: 'ワードロード（32bit）', unit: 'LD' },
  LH: { name: 'lh', syntax: 'lh rd, imm(rs1)', desc: 'ハーフワードロード（符号拡張）', unit: 'LD' },
  LB: { name: 'lb', syntax: 'lb rd, imm(rs1)', desc: 'バイトロード（符号拡張）', unit: 'LD' },
  LBU: { name: 'lbu', syntax: 'lbu rd, imm(rs1)', desc: 'バイトロード（ゼロ拡張）', unit: 'LD' },
  SW: { name: 'sw', syntax: 'sw rs2, imm(rs1)', desc: 'ワードストア', unit: 'ST' },
  SH: { name: 'sh', syntax: 'sh rs2, imm(rs1)', desc: 'ハーフワードストア', unit: 'ST' },
  SB: { name: 'sb', syntax: 'sb rs2, imm(rs1)', desc: 'バイトストア', unit: 'ST' },
  // 分岐・ジャンプ
  BEQ: { name: 'beq', syntax: 'beq rs1, rs2, label', desc: '等しければジャンプ', unit: 'BR' },
  BNE: { name: 'bne', syntax: 'bne rs1, rs2, label', desc: '異なければジャンプ', unit: 'BR' },
  BLT: { name: 'blt', syntax: 'blt rs1, rs2, label', desc: '小さければジャンプ（符号付き）', unit: 'BR' },
  BGE: { name: 'bge', syntax: 'bge rs1, rs2, label', desc: '以上ならジャンプ（符号付き）', unit: 'BR' },
  BLTU: { name: 'bltu', syntax: 'bltu rs1, rs2, label', desc: '小さければジャンプ（符号なし）', unit: 'BR' },
  BGEU: { name: 'bgeu', syntax: 'bgeu rs1, rs2, label', desc: '以上ならジャンプ（符号なし）', unit: 'BR' },
  JAL: { name: 'jal', syntax: 'jal rd, label', desc: '無条件ジャンプ + rd = PC+4', unit: 'BR' },
  JALR: { name: 'jalr', syntax: 'jalr rd, rs, imm', desc: 'register indirect ジャンプ', unit: 'BR' },
};

const UNIT_COLORS: Record<string, string> = {
  ALU: '#58a6ff',
  MUL: '#bc8cff',
  LD: '#39d2c0',
  ST: '#f0883e',
  BR: '#d29922',
};

interface HoverInfo {
  info: InstrInfo;
  x: number;
  y: number;
}

/**
 * ソースエディタに命令ホバー・ツールチップを被せるラッパー。
 * textarea 上のマウス位置から 1 命令を判定し、 mnemonic に
 * ホバーしている場合のみ固定位置のポップオーバーを表示する。
 */
export function SourceEditorWithHelp({
  value,
  onChange,
  onBlur,
}: {
  value: string;
  onChange: (v: string) => void;
  onBlur: () => void;
}) {
  const [hover, setHover] = useState<HoverInfo | null>(null);

  const handleMouseMove = (e: React.MouseEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    // マウス位置 → 行・列
    const rect = ta.getBoundingClientRect();
    const style = window.getComputedStyle(ta);
    const lineHeight = parseFloat(style.lineHeight) || 18;
    const charWidth = parseFloat(style.fontSize) * 0.6 || 7.2;
    const paddingLeft = parseFloat(style.paddingLeft) || 8;
    const paddingTop = parseFloat(style.paddingTop) || 8;

    const col = Math.floor((e.clientX - rect.left - paddingLeft) / charWidth);
    const row = Math.floor((e.clientY - rect.top - paddingTop) / lineHeight);

    const lines = value.split('\n');
    if (row < 0 || row >= lines.length) {
      setHover(null);
      return;
    }
    const line = lines[row];
    if (col < 0 || col >= line.length) {
      setHover(null);
      return;
    }

    // 行頭（ラベル）を飛ばして最初のトークン = mnemonic を判定
    const tokens = line.slice(col >= 0 ? 0 : 0).trimStart().split(/[\s,]+/);
    // マウス列にヒットするトークンを探す
    let start = 0;
    let mnemonicTok = '';
    for (const tok of tokens) {
      const end = start + tok.length;
      if (col >= start && col < end && !tok.endsWith(':')) {
        mnemonicTok = tok.toUpperCase();
        break;
      }
      start = end + 1;
    }
    if (!mnemonicTok) {
      // ラベル行の「label:」上でも help が出ないので null
      setHover(null);
      return;
    }

    const info = INSTR_DB[mnemonicTok];
    if (!info) {
      setHover(null);
      return;
    }
    setHover({ info, x: e.clientX, y: e.clientY });
  };

  return (
    <div style={{ position: 'relative' }}>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => {
          setHover(null);
          onBlur();
        }}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHover(null)}
        spellCheck={false}
      />
      {hover && (
        <div
          style={{
            position: 'fixed',
            left: Math.min(hover.x + 14, window.innerWidth - 280),
            top: hover.y + 16,
            zIndex: 1000,
            maxWidth: 260,
            background: '#161b22',
            border: `1px solid ${hover.info.unit ? UNIT_COLORS[hover.info.unit] : '#58a6ff'}`,
            borderRadius: 6,
            padding: '8px 10px',
            fontSize: 12,
            color: '#c9d1d9',
            boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
            pointerEvents: 'none',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
            <code style={{ color: '#79c0ff', fontWeight: 'bold', fontSize: 13 }}>{hover.info.name}</code>
            {hover.info.unit && (
              <span
                style={{
                  fontSize: 10,
                  color: UNIT_COLORS[hover.info.unit],
                  border: `1px solid ${UNIT_COLORS[hover.info.unit]}`,
                  borderRadius: 3,
                  padding: '0 4px',
                }}
              >
                {hover.info.unit}
              </span>
            )}
          </div>
          <div style={{ color: '#8b949e', fontSize: 11, marginBottom: 3 }}>{hover.info.desc}</div>
          <code style={{ fontSize: 11, color: '#7ee787' }}>{hover.info.syntax}</code>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// フル・リファレンスペネル（アコーディオン・検索付き）
// ─────────────────────────────────────────────────────────────

interface InstrGroup {
  title: string;
  instrs: InstrInfo[];
}

const GROUPS: InstrGroup[] = [
  {
    title: '疑似命令（asm 拡張）',
    instrs: [INSTR_DB.LI, INSTR_DB.MV, INSTR_DB.NOP, INSTR_DB.J, INSTR_DB.CALL, INSTR_DB.RET],
  },
  {
    title: '算術・論理（R-type）',
    instrs: [INSTR_DB.ADD, INSTR_DB.SUB, INSTR_DB.AND, INSTR_DB.OR, INSTR_DB.XOR, INSTR_DB.SLT, INSTR_DB.SLTU, INSTR_DB.SLL, INSTR_DB.SRL, INSTR_DB.SRA],
  },
  {
    title: '即値算術（I-type）',
    instrs: [INSTR_DB.ADDI, INSTR_DB.ANDI, INSTR_DB.ORI, INSTR_DB.XORI, INSTR_DB.SLTI, INSTR_DB.SLTIU, INSTR_DB.SLLI, INSTR_DB.SRLI, INSTR_DB.SRAI, INSTR_DB.LUI, INSTR_DB.AUIPC],
  },
  {
    title: '乗算除算（M拡張）',
    instrs: [INSTR_DB.MUL, INSTR_DB.MULH, INSTR_DB.DIV, INSTR_DB.REM],
  },
  {
    title: 'ロード / ストア',
    instrs: [INSTR_DB.LW, INSTR_DB.LH, INSTR_DB.LB, INSTR_DB.LBU, INSTR_DB.SW, INSTR_DB.SH, INSTR_DB.SB],
  },
  {
    title: '分岐・ジャンプ',
    instrs: [INSTR_DB.BEQ, INSTR_DB.BNE, INSTR_DB.BLT, INSTR_DB.BGE, INSTR_DB.BLTU, INSTR_DB.BGEU, INSTR_DB.JAL, INSTR_DB.JALR],
  },
];

const REGNOTES = [
  'レジスタ名: a0-a7, t0-t6, s0-s11, ra, sp, gp, tp, zero または x0-x31',
  '即値: 10進（10, -1）または 16進（0x200）',
  'ラベル: "label:" で定義、分岐/j のターゲットに使用',
  'コメント: # または ; から行末まで',
  '命令は 1 行 1 命令',
];

/** フル・リファレンスペネル（アコーディオン・検索付き） */
export function InstrHelp() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const q = query.trim().toLowerCase();
  const groups = q
    ? GROUPS.map((g) => ({
        ...g,
        instrs: g.instrs.filter(
          (i) =>
            i.name.toLowerCase().includes(q) ||
            i.desc.toLowerCase().includes(q) ||
            i.syntax.toLowerCase().includes(q),
        ),
      })).filter((g) => g.instrs.length > 0)
    : GROUPS;

  return (
    <div className="panel">
      <h2 style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => setOpen(!open)}>
        {open ? '▼' : '▶'} RISC-V 命令ヘルプ（全一覧）
      </h2>
      {open && (
        <div style={{ fontSize: 12 }}>
          <input
            type="text"
            placeholder="命令名で検索（例: add, lw, bne）"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              marginBottom: 8,
              padding: '4px 8px',
              background: '#0d1117',
              color: '#c9d1d9',
              border: '1px solid #30363d',
              borderRadius: 4,
            }}
          />
          {groups.map((g) => (
            <div key={g.title} style={{ marginBottom: 10 }}>
              <div style={{ color: '#58a6ff', fontWeight: 'bold', marginBottom: 4 }}>{g.title}</div>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <tbody>
                  {g.instrs.map((i) => (
                    <tr key={i.name} style={{ borderBottom: '1px solid #21262d' }}>
                      <td style={{ padding: '3px 4px', whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                        <code style={{ color: '#79c0ff' }}>{i.name}</code>
                      </td>
                      <td style={{ padding: '3px 4px', verticalAlign: 'top' }}>
                        <div style={{ color: '#c9d1d9' }}>{i.desc}</div>
                        <div className="dim" style={{ fontSize: 10 }}>
                          例: {i.syntax}
                          {i.unit ? ` ・ ${i.unit}` : ''}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          <div style={{ color: '#8b949e', borderTop: '1px solid #30363d', paddingTop: 6 }}>
            <div style={{ fontWeight: 'bold', marginBottom: 2 }}>記法メモ</div>
            {REGNOTES.map((n) => (
              <div key={n} style={{ fontSize: 11 }}>
                ・{n}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}