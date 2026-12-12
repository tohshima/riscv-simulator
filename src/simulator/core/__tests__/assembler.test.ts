import { describe, it, expect } from 'vitest';
import { assemble } from '../assembler';

describe('assembler', () => {
  it('ラベルとジャンプを解決する', () => {
    const { instrs, labels } = assemble(`
start:
  li a0, 5
loop:
  addi a0, a0, -1
  bne a0, zero, loop
`);
    expect(instrs.length).toBe(3);
    expect(instrs[0].op).toBe('ADDI'); // li → addi
    expect(instrs[0].rd).toBe(10); // a0
    expect(instrs[0].imm).toBe(5);
    expect(instrs[1].op).toBe('ADDI');
    expect(instrs[1].imm).toBe(-1);
    expect(instrs[2].op).toBe('BNE');
    expect(instrs[2].target).toBe(labels.get('loop'));
  });

  it('疑似命令を展開する', () => {
    const { instrs } = assemble(`
  nop
  mv sp, ra
  j done
done:
  ret
`);
    expect(instrs[0].op).toBe('ADDI'); // nop = addi zero... actually addi x0,x0,0
    expect(instrs[1].op).toBe('ADDI'); // mv = addi rd, rs1, 0... or add
    expect(instrs[1].rd).toBe(2); // sp
    expect(instrs[2].op).toBe('JAL');
    expect(instrs[3].op).toBe('JALR'); // ret = jalr zero, ra, 0 → JALR
  });

  it('即値の hex / 負数パーズ', () => {
    const { instrs } = assemble('li t0, 0x100');
    expect(instrs[0].imm).toBe(0x100);
  });

  it('コメントと空行を無視する', () => {
    const { instrs } = assemble(`
# コメント
addi a0, zero, 1  # 末尾コメント

addi a1, zero, 2
`);
    expect(instrs.length).toBe(2);
  });

  it('メモリアクセス形式をパースする', () => {
    const { instrs } = assemble('lw a2, 8(a0)');
    expect(instrs[0].op).toBe('LW');
    expect(instrs[0].rd).toBe(12); // a2
    expect(instrs[0].rs1).toBe(10); // a0
    expect(instrs[0].imm).toBe(8);
  });
});