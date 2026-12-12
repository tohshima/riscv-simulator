// ─────────────────────────────────────────────────────────────
// デモ用サンプルプログラム
// 各プログラムはミニアセンブリ形式のテキスト。
// ─────────────────────────────────────────────────────────────

export interface SampleProgram {
  name: string;
  description: string;
  source: string;
}

export const SAMPLE_PROGRAMS: SampleProgram[] = [
  {
    name: 'fibonacci',
    description: '分岐ループ（分岐予測の見せ）: a0=10 で a2=89, a1=55',
    source: `
# a1=0, a2=1 から 10 回 a3=a1+a2 を繰り返す（分岐予測ループ）
# 最終結果: a2 = 89, a1 = 55
li a0, 10
li a1, 0
li a2, 1
loop:
  add a3, a1, a2    # a3 = a1 + a2
  mv a1, a2         # a1 = a2
  mv a2, a3         # a2 = a3
  addi a0, a0, -1   # a0--
  bne a0, zero, loop
`,
  },
  {
    name: 'dependent_chain',
    description: 'LOAD 依存チェーン（OoO の待ったなしを見せる）',
    source: `
# メモリから読み出した値を次々に依存させて計算
# 各 LW は前回の LW の結果に依存 → OoO でも直列化
li a0, 0x100        # ベースアドレス
lw a1, 0(a0)        # a1 = mem[0x100]
lw a2, 4(a0)        # a2 = mem[0x104]（独立: 並列化可能）
add a3, a1, a2      # a3 = a1 + a2（a1 に依存）
lw a4, 8(a0)        # a4 = mem[0x108]（独立）
add a5, a3, a4      # a5 = a3 + a4（a3 に依存 → チェーン）
add a6, a5, a1      # a6 = a5 + a1（さらに依存）
`,
  },
  {
    name: 'store_forwarding',
    description: 'ストア→ロード フォワーディング（直後に同じアドレスを読む）',
    source: `
# ストアした直後に同じアドレスをロード → フォワーディング発動
li a0, 0x200        # ベースアドレス
li a1, 42           # 値
sw a1, 0(a0)        # mem[0x200] = 42
lw a2, 0(a0)        # a2 = mem[0x200]（ストア直後 → フォワーディング）
add a3, a2, a1      # a3 = a2 + a1 = 84
`,
  },
  {
    name: 'branch_hazard',
    description: '分岐ハザード（予測誤り → squash を見せる）',
    source: `
# 予測が外れる分岐: 最初 not taken predicted だが実際は taken
li a0, 5
li a1, 3
beq a0, a1, skip    # a0 != a1 → not taken（予測も not taken → 正解）
addi a2, a0, 1      # a2 = 6
skip:
  # ここから分岐予測が外れるケース
  li a3, 10
  li a4, 10
  beq a3, a4, target  # a3 == a4 → taken（予測: 学習済みなら taken）
  addi a5, a3, 1      # 予測誤りなら this は実行されない
target:
  addi a6, a4, 1      # a6 = 11
`,
  },
  {
    name: 'loop_unroll_demo',
    description: 'ループの展開（分岐予測の精度向上を見せる）',
    source: `
# 同じ分岐を繰り返し → 2bitカウンタが taken に収束
li a0, 8
loop:
  addi a1, a1, 1     # a1++
  addi a0, a0, -1
  bne a0, zero, loop  # 8回ループ → 予測が次第に正確に
  # ループ終了後
  addi a2, zero, 99
`,
  },
  {
    name: 'throughput_steady',
    description: 'パイプライン定常状態（I-Cache ヒット続き・真の独立命令で 2 命令/サイクル）',
    source: `
# 真に独立した ALU 命令の連続（データ依存なし）。
# I-Cache はヒット続き → fetch 幅2 が効き、ALU×2 の同時発行・同時実行が見える
li a0, 1
li a1, 2
li a2, 3
li a3, 4
li a4, 5
li a5, 6
li a6, 7
li a7, 8
li t0, 9
li t1, 10
li t2, 11
li t3, 12
li t4, 13
li t5, 14
li s0, 15
li s1, 16
li s2, 17
li s3, 18
li s4, 19
li s5, 20
`,
  },
  {
    name: 'ooo_wide_window',
    description: 'OoO 実行幅（依存なし命令の波 → ROB 使用率と IPC の向上）',
    source: `
# 依存なしの ALU 命令を大量に流し、ROB/RS を埋めて
# スーパースカラ発行（ALU×2）と OoO の効果を観測する
li a0, 1
li a1, 2
li a2, 3
li a3, 4
add a4, a0, a1       # a4 = 3
add a5, a2, a3       # a5 = 7
add a6, a4, a5       # a6 = 10
add a7, a6, a0       # a7 = 11
li t0, 100
li t1, 200
add t2, t0, t1       # t2 = 300
add t3, t2, t0       # t3 = 400
add t4, t3, t1       # t4 = 600
add t5, t4, t2       # t5 = 900
li s0, 1
li s1, 2
add s2, s0, s1       # s2 = 3
add s3, s2, s0       # s3 = 4
add s4, s3, s1       # s4 = 6
add s5, s4, s2       # s5 = 9
`,
  },
];

/** デフォルトで読み込むプログラム */
export const DEFAULT_PROGRAM = SAMPLE_PROGRAMS[0];