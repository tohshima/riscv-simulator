// ─────────────────────────────────────────────────────────────
// シミュレータ本体: Tomasulo方式 OoO エンジン
//
// 設計ポイント（デッドロック回避のため一貫して扱う）:
// - 物理レジスタは初期値で identity マッピング (rat[i] = i, 全 ready)
// - リネーム時: 新物理レジスタをフリーリストから確保、旧マッピングは
//   ROBエントリに記録し、commit 時に旧レジスタを解放
// - 分岐チェックポイント: dispatch 時に RAT + allocLog 長を保存。
//   誤予測時は RAT 復元 + チェックポイント以降の確保を全部解放
// - 発行可否は physReady[] を毎サイクル直接チェック（wake-up管理不要）
// ─────────────────────────────────────────────────────────────

import { ARCH } from './config';
import { assemble } from './assembler';
import { Cache } from './cache';
import { BranchPredictor } from './branch_predictor';
import { execute } from './execute';
import {
  Instr,
  PipelineStageActivity,
  PhysRegInfo,
  RobEntry,
  RsEntry,
  SimEvent,
  SimSnapshot,
  SimStats,
  UnitActivity,
  UnitType,
} from './types';

const PROGRAM_BASE = 0x80000000;

/** 実行中の命令 */
interface InFlight {
  instr: Instr;
  robIdx: number;
  physDst: number | null;
  /** ディスパッチ時に解決した物理レジスタ（execute 時のオペランド解決に使用） */
  physRs1: number | null;
  physRs2: number | null;
  doneCycle: number;
  /** LD: issue 時点で解決済みのロード値 */
  loadedValue?: number;
  /** ST: issue 時点で解決済みのストア値（execute 時点の物理レジスタに依存しない） */
  storeValue?: number;
  /** ST: issue 時点で解決済みのストアアドレス */
  storeAddr?: number;
}

/** RS エントリ */
interface RsItem {
  instr: Instr;
  unit: UnitType;
  physDst: number | null;
  physRs1: number | null;
  physRs2: number | null;
  robIdx: number;
}

/** 分岐チェックポイント */
interface Checkpoint {
  rat: number[];
  allocLogLen: number;
}

/** 物理レジスタ確保記録（squash 時の解放用） */
interface AllocRecord {
  phys: number;
}

export class Machine {
  // プログラム
  private instrs: Instr[] = [];
  private programName = 'unnamed';
  private pc = PROGRAM_BASE;
  private cycle = 0;
  private halted = false;

  // アーキテクチャ状態
  private archRegs: number[] = new Array(ARCH.NUM_ARCH_REGS).fill(0);
  private mem = new Int32Array(ARCH.MEM_SIZE);
  private cache: Cache;
  private bpu: BranchPredictor;

  // 物理レジスタ（identity 初期化: arch 0-31 は固定、32-63 はフリーリスト）
  private physVal: number[] = new Array(ARCH.NUM_PHYS_REGS).fill(0);
  private physReady: boolean[] = new Array(ARCH.NUM_PHYS_REGS).fill(true);
  private physWriter: (number | null)[] = new Array(ARCH.NUM_PHYS_REGS).fill(null);
  private rat: number[] = new Array(ARCH.NUM_ARCH_REGS).fill(0);
  private freeList: number[] = [];
  private allocLog: AllocRecord[] = [];

  // ROB（循環バッファ）
  private rob: (RobEntry | null)[] = new Array(ARCH.ROB_SIZE).fill(null);
  private robOldPhys: (number | null)[] = new Array(ARCH.ROB_SIZE).fill(null); // commit時に解放する旧物理レジスタ
  private robHead = 0;
  private robTail = 0;
  private robCount = 0;

  // RS / 実行中
  private rs: RsItem[] = [];
  private inflight: InFlight[] = [];

  // フロントエンドバッファ
  private fetchQ: Instr[] = [];
  private renameQ: Instr[] = [];
  private fetchStall = 0;
  /** 直近サイクルの I-Cache 結果（UI 表示用: ミスならFetchブロックを点滅させる） */
  private lastIfetchHit: boolean | null = null;

  // 直近のステージ活動（可視化用）
  private lastDispatched: Instr | null = null;
  private lastIssued: Instr | null = null;
  private lastCommitted: Instr | null = null;

  // 分岐チェックポイント
  private checkpoints = new Map<number, Checkpoint>();

  // 統計
  private retiredInstrs = 0;
  private issuedInstrs = 0;
  private executedInstrs = 0;

  // イベント（全履歴。ガントチャート等が全体を必要とする）
  private events: SimEvent[] = [];

  constructor() {
    this.cache = new Cache(this.mem);
    this.bpu = new BranchPredictor();
    // identity マッピング初期化
    for (let i = 0; i < ARCH.NUM_ARCH_REGS; i++) {
      this.rat[i] = i;
    }
    // フリーリスト初期化（物理レジスタ 32-63 を使用可能に）
    // 0-31 はアーキテクチャレジスタに固定割当
    this.freeList = Array.from({ length: ARCH.NUM_PHYS_REGS }, (_, i) => i + 32);
  }

  /** プログラムをロードして初期化 */
  loadProgram(name: string, source: string): void {
    this.programName = name;
    const result = assemble(source);
    this.instrs = result.instrs;
    this.reset();
  }

  private reset(): void {
    this.pc = PROGRAM_BASE;
    this.cycle = 0;
    this.halted = false;

    // identity マッピング初期化（アーキレジスタ 0-31 は固定割当）
    for (let i = 0; i < ARCH.NUM_ARCH_REGS; i++) {
      this.rat[i] = i;
    }
    // フリーリスト初期化（物理レジスタ 32-63 を使用可能に）
    this.freeList = Array.from({ length: ARCH.NUM_PHYS_REGS - 32 }, (_, i) => i + 32);

    this.archRegs = new Array(ARCH.NUM_ARCH_REGS).fill(0);
    this.mem = new Int32Array(ARCH.MEM_SIZE);
    this.cache = new Cache(this.mem);
    this.bpu = new BranchPredictor();

    this.physVal = new Array(ARCH.NUM_PHYS_REGS).fill(0);
    this.physReady = new Array(ARCH.NUM_PHYS_REGS).fill(true);
    this.physWriter = new Array(ARCH.NUM_PHYS_REGS).fill(null);
    this.allocLog = [];

    this.rob = new Array(ARCH.ROB_SIZE).fill(null);
    this.robOldPhys = new Array(ARCH.ROB_SIZE).fill(null);
    this.robHead = 0;
    this.robTail = 0;
    this.robCount = 0;

    this.rs = [];
    this.inflight = [];
    this.fetchQ = [];
    this.renameQ = [];
    this.fetchStall = 0;
    this.lastIfetchHit = null;

    this.lastDispatched = null;
    this.lastIssued = null;
    this.lastCommitted = null;

    this.checkpoints.clear();
    this.retiredInstrs = 0;
    this.issuedInstrs = 0;
    this.executedInstrs = 0;
    this.events = [];
    this.cycleActivity = { fetch: [], rename: [], dispatch: [], issue: [], execute: [], commit: [] };
  }

  // ─────────────────────────────────────────────────────────
  // 1サイクル進行: Execute → Commit → Issue → Dispatch → Rename → Fetch
  //
  // 各ステージは「1命令ずつ進むパイプライン」として独立した
  // スロットを持つ（命令 A が Execute 中でも、命令 B が同じサイクルに
  // Fetch/Rename/Dispatch/Issue を進行できる = ステージ並列）。
  // ─────────────────────────────────────────────────────────

  step(): void {
    if (this.halted) return;
    this.cycle++;

    // サイクル進行順序（各ステージは独立スロット = ステージ並列）:
    //  1. Execute  … 完了命令の書き戻し + 分岐検証（squash）
    //  2. Commit   … ROB head の順序コミット
    //  3. Issue    … RS からユニットへ発行（ALU は 2 命令/サイクル可）
    //  4. Dispatch … リネーム → ROB 予約 → RS 投入（幅 2）
    //  5. Rename   … fetchQ → renameQ（幅 2）
    //  6. Fetch    … 命令取得 + 分岐予測（幅 2、I-Cache アクセス）
    //
    // 各 step* は「そのサイクルに活動した命令」を this.cycleActivity に記録する。
    this.cycleActivity = {
      fetch: [],
      rename: [],
      dispatch: [],
      issue: [],
      execute: [],
      commit: [],
    };

    this.stepExecute();
    this.stepCommit();
    this.stepIssue();
    this.stepDispatch();
    this.stepRename();
    this.stepFetch();
    this.checkHalt();
  }

  /** このサイクルで各ステージが処理した命令（snapshot で UI に渡す） */
  private cycleActivity: {
    fetch: Instr[];
    rename: Instr[];
    dispatch: Instr[];
    issue: Instr[];
    execute: Instr[];
    commit: Instr[];
  } = { fetch: [], rename: [], dispatch: [], issue: [], execute: [], commit: [] };

  // ── Fetch: 命令取得 + 分岐予測 ────────────────────────────

  /** フェッチ幅: 1 サイクルに最大 2 命令をフェッチする（スーパースカラ） */
  private stepFetch(): void {
    // I-Cache ミス・ペナルティ中: 命令を供給できない（バックエンドは並列に動き続ける）
    if (this.fetchStall > 0) {
      this.fetchStall--;
      return;
    }
    // フェッチ幅2: fetchQ に空きがある分だけ取得する
    if (this.fetchQ.length >= ARCH.FETCH_WIDTH) return;
    if (this.pc >= PROGRAM_BASE + this.instrs.length * 4) return;

    // 1 サイクルに最大 FETCH_WIDTH 命令フェッチ（I-Cache ライン内の後続命令も拾う）
    // fetchQ に空きがある限り補充する（フェッチ幅 = 供給幅）
    let pc = this.pc;
    while (
      this.fetchQ.length < ARCH.FETCH_WIDTH &&
      pc < PROGRAM_BASE + this.instrs.length * 4
    ) {
      const instr = this.instrs.find((i) => i.pc === pc);
      if (instr === undefined) break;

      // 命令フェッチ（I-Cache）
      const fetchResult = this.cache.access(pc, 'IFETCH', this.cycle);
      this.lastIfetchHit = fetchResult.hit;
      this.pushEvent(fetchResult.hit ? 'CACHE_HIT' : 'CACHE_MISS', instr.id,
        `ifetch ${this.hex(pc)} ${fetchResult.hit ? 'HIT' : 'MISS'}`);
      if (!fetchResult.hit) {
        // ミス: ラインは填充済み。 penalty サイクル間はフェッチ停止
        // （バックエンドの他ステージは並列に動き続け、ROB/RS を順に消化する）
        this.fetchStall = ARCH.IFETCH_MISS_PENALTY;
        this.pc = pc;
        return;
      }

      // 次 PC の決定（分岐予測）
      let nextPc = pc + 4;
      if (instr.op === 'JAL') {
        // 无条件ジャンプ: 静的ターゲット
        nextPc = instr.target;
      } else if (instr.isBranch || instr.op === 'JALR') {
        const pred = this.bpu.predict(pc);
        this.pushEvent('BRANCH_PREDICT', instr.id,
          `predict ${this.hex(pc)} ${pred.taken ? 'TAKEN' : 'NOT'} → ${this.hex(pred.target)}`);
        if (pred.taken) nextPc = pred.target;
      }

      this.fetchQ.push(instr);
      this.cycleActivity.fetch.push(instr);
      pc = nextPc;

      // 分岐命令でフェッチ完了（予測 taken なら次はターゲットから）
      if (instr.isBranch || instr.isJump || instr.op === 'JALR') break;
    }
    this.pc = pc;
  }

  // ── Rename: fetchQ → renameQ ─────────────────────────────

  private stepRename(): void {
    if (this.renameQ.length >= 2) return;
    while (this.fetchQ.length > 0 && this.renameQ.length < 2) {
      const instr = this.fetchQ.shift()!;
      this.renameQ.push(instr);
      this.cycleActivity.rename.push(instr);
      this.pushEvent('RENAME', instr.id, `rename ${instr.text}`);
    }
  }

  // ── Dispatch: リネーム + ROB予約 + RS投入 ────────────────

  private stepDispatch(): void {
    // ディスパッチ幅2
    let dispatched = 0;
    while (this.renameQ.length > 0 && dispatched < 2) {
      const instr = this.renameQ[0];
      const ok = this.dispatch(instr);
      if (!ok) {
        break; // ROB/RS/フリーリストが満杯 → stalls
      }
      this.renameQ.shift();
      dispatched++;
      this.cycleActivity.dispatch.push(instr);
      this.lastDispatched = instr;
    }
  }

  private dispatch(instr: Instr): boolean {
    if (this.robCount >= ARCH.ROB_SIZE) return false;

    // 物理レジスタ確保
    let physDst: number | null = null;
    let oldPhys: number | null = null;
    if (instr.rd !== null && instr.rd !== 0) {
      const popped = this.freeList.pop();
      if (popped === undefined) {
        // フリーリスト枯渇: ディスパッチ不能（バックプレッシャー）
        return false;
      }
      physDst = popped;
      oldPhys = this.rat[instr.rd];
      this.allocLog.push({ phys: physDst });
      this.physReady[physDst] = false;
      this.physWriter[physDst] = instr.id;
    }

    // 物理ソース解決（identity 初期化により x0 も含め常に安全）
    // 重要: physDst を RAT に書き込む前に解決する必要がある
    const physRs1 = instr.rs1 !== null ? this.rat[instr.rs1] : null;
    const physRs2 = instr.rs2 !== null ? this.rat[instr.rs2] : null;

    // ROB 予約
    const robIdx = this.robTail;
    this.rob[robIdx] = {
      instr,
      physDst,
      status: 'exec',
      result: null,
      valid: true,
    };
    this.robOldPhys[robIdx] = oldPhys;
    this.robTail = (this.robTail + 1) % ARCH.ROB_SIZE;
    this.robCount++;

    // RS 投入
    this.rs.push({
      instr,
      unit: instr.unit,
      physDst,
      physRs1,
      physRs2,
      robIdx,
    });

    // 分岐チェックポイント（この命令自身のリネーム前の状態）
    if (instr.isBranch || instr.isJump || instr.op === 'JALR') {
      this.checkpoints.set(instr.id, {
        rat: [...this.rat],
        allocLogLen: this.allocLog.length - (physDst !== null ? 1 : 0),
      });
    }

    // RAT 更新
    if (instr.rd !== null && instr.rd !== 0 && physDst !== null) {
      this.rat[instr.rd] = physDst;
    }

    this.pushEvent('DISPATCH', instr.id, `dispatch ${instr.text} → phys=${physDst ?? '-'} RS(${instr.unit})`);
    return true;
  }

  // ── Issue: RS → 実行ユニット ─────────────────────────────

  private stepIssue(): void {
    const capacity: Record<UnitType, number> = {
      ALU: 2,
      MUL: 1,
      LD: 1,
      ST: 1,
      BR: 1,
    };
    const running: Record<UnitType, number> = { ALU: 0, MUL: 0, LD: 0, ST: 0, BR: 0 };
    for (const ex of this.inflight) running[ex.instr.unit]++;

    const latency: Record<UnitType, number> = {
      ALU: ARCH.LAT_ALU,
      MUL: ARCH.LAT_MUL,
      LD: ARCH.LAT_LOAD,
      ST: ARCH.LAT_STORE,
      BR: ARCH.LAT_BRANCH,
    };

    // ディスパッチ順に発行。ユニット容量（ALU=2）の範囲で複数命令を
    // 同一サイクルに発行する（スーパースカラ）。
    const remaining: RsItem[] = [];
    for (const item of this.rs) {
      const unit = item.unit;
      // ユニットがビジーなら後続の同ユニット命令も待つ（in-order issue）
      if (running[unit] >= capacity[unit]) {
        remaining.push(item);
        continue;
      }
      // オペランド準備チェック（physReady を直接見る → wake-up 不要）
      const rs1Ok = item.physRs1 === null || this.physReady[item.physRs1];
      const rs2Ok = item.physRs2 === null || this.physReady[item.physRs2];
      if (!rs1Ok || !rs2Ok) {
        remaining.push(item);
        continue;
      }

      // 発行（容量チェック通過 = ユニットに空きあり）
      running[unit]++;
      let doneCycle = this.cycle + latency[unit];
      let loadedValue: number | undefined;

      // LD/ST: issue 時点でキャッシュアクセス（ヒット/ミスでレイテンシ変化）
      // 物理アドレスは「リネーム時の RAT」で解決する必要がある（OoO で
      // 後続命令がレジスタを上書きしても、この命令のアドレスは変わらない）
      let storeValue: number | undefined;
      let storeAddr: number | undefined;
      let memValue: number | undefined;
      if (unit === 'LD' || unit === 'ST') {
        const rs1Arch = item.instr.rs1 ?? 0;
        const base = this.physVal[this.rat[rs1Arch]];
        const addr = base + item.instr.imm;
        const res = this.cache.access(addr, unit === 'LD' ? 'LOAD' : 'STORE', this.cycle);
        this.pushEvent(res.hit ? 'CACHE_HIT' : 'CACHE_MISS', item.instr.id,
          `${unit === 'LD' ? 'load' : 'store'} ${this.hex(addr)} ${res.hit ? 'HIT' : 'MISS'}`);
        // ST: ストア値（rs2）を issue 時点で物理レジスタから解決して保持する。
        // execute 時点では物理レジスタが書き換えられている可能性があるため、
        // 「実行時点の値」ではなく「issue 時点の値」でストアする。
        if (unit === 'ST') {
          const v = item.physRs2 !== null ? this.physVal[item.physRs2] : 0;
          storeValue = item.instr.op === 'SH' ? v & 0xffff : item.instr.op === 'SB' ? v & 0xff : v;
          storeAddr = addr;
          // ストア値を storeBuffer に先行投入（OoO: lw が sw より先に
          // 完了しても、フォワーディングで正しい値を読めるようにする）
          this.cache.addStoreBuffer(addr, storeValue, this.cycle);
        }
        if (!res.hit) doneCycle = this.cycle + res.cycles;
      }

      this.inflight.push({
        instr: item.instr,
        robIdx: item.robIdx,
        physDst: item.physDst,
        physRs1: item.physRs1,
        physRs2: item.physRs2,
        doneCycle,
        loadedValue: memValue,
        storeValue,
        storeAddr,
      });
      this.issuedInstrs++;
      this.cycleActivity.issue.push(item.instr);
      this.lastIssued = item.instr;
      this.pushEvent('ISSUE', item.instr.id, `issue ${item.instr.text} → ${unit} (lat=${doneCycle - this.cycle})`);
    }
    this.rs = remaining;
  }

  /**
   * テスト・デバッグ用: 指定サイクルまでに ALU が 2 命令同時発行されたか
   * （スーパースカラの証拠）。イベントログから復元する。
   */
  countSuperscalarIssues(): number {
    const issueCycles = new Map<number, number>();
    for (const ev of this.events) {
      if (ev.type === 'ISSUE' && ev.instrId !== null) {
        issueCycles.set(ev.instrId, ev.cycle);
      }
    }
    const byCycle = new Map<number, number>();
    for (const cycle of issueCycles.values()) {
      byCycle.set(cycle, (byCycle.get(cycle) ?? 0) + 1);
    }
    let count = 0;
    for (const n of byCycle.values()) if (n >= 2) count++;
    return count;
  }

  // ── Execute: 完了処理 + CDB + 分岐検証 ───────────────────

  private stepExecute(): void {
    const stillRunning: InFlight[] = [];

    for (const ex of this.inflight) {
      if (this.cycle < ex.doneCycle) {
        stillRunning.push(ex);
        continue;
      }

      const { instr, robIdx, physDst } = ex;

      // ROBエントリの妥当性チェック（squash済みなら捨てる）
      const robEntry = this.rob[robIdx];
      if (robEntry === null || !robEntry.valid) {
        continue;
      }

      // オペランド解決（ディスパッチ時に確保した物理レジスタから読む）
      const rs1Val = ex.physRs1 !== null ? this.physVal[ex.physRs1] : 0;
      const rs2Val = ex.physRs2 !== null ? this.physVal[ex.physRs2] : 0;

      // 実行
      let result;
      try {
        result = execute(instr, rs1Val, rs2Val, this.cache, this.cycle);
      } catch {
        // 未対応命令: 0 として続行
        result = { value: 0, cycles: 1, cacheHit: true };
      }

      // LD: 完了サイクル（execute 時点）でキャッシュを再アクセスし、
      // storeBuffer のフォワーディング値を拾う（sw→lw の正確な顺序実行）。
      if (instr.isLoad) {
        const rs1Arch = instr.rs1 ?? 0;
        const base = this.physVal[this.rat[rs1Arch]];
        const addr = base + instr.imm;
        const res = this.cache.access(addr, 'LOAD', this.cycle);
        result = { ...result, value: res.value };
      }

      // ST は issue 時点で解決済みのストア値・アドレスを使う。
      // execute() は storeBuffer に「実行時点のrs2値」を入れてしまうが、
      // OoO では後続命令が物理レジスタを上書きし得るため、
      // storeBuffer を issue 時点の値で上書きする（フォワーディングの正確性確保）
      if (instr.isStore && ex.storeValue !== undefined && ex.storeAddr !== undefined) {
        result = { ...result, storeValue: ex.storeValue, storeAddr: ex.storeAddr };
        this.cache.resetStoreBufferEntry(ex.storeAddr, ex.storeValue);
      }

      this.executedInstrs++;
      this.cycleActivity.execute.push(instr);
      this.pushEvent('EXECUTE', instr.id, `exec ${instr.text} = ${result.value}`);

      // 分岐・ジャンプ検証
      if (instr.isBranch || instr.op === 'JALR' || instr.op === 'JAL') {
        let actualTaken: boolean;
        let actualTarget: number;

        if (instr.op === 'JAL') {
          actualTaken = true;
          actualTarget = instr.target;
        } else {
          actualTaken = result.branchTaken ?? false;
          actualTarget = result.branchTarget ?? instr.pc + 4;
        }

        const correct = this.bpu.update(instr.pc, actualTaken, actualTarget);
        this.pushEvent(correct ? 'BRANCH_PREDICT' : 'BRANCH_MISPREDICT', instr.id,
          `${correct ? 'predict OK' : 'MISPREDICT'} ${this.hex(instr.pc)} actual=${actualTaken ? 'TAKEN' : 'NOT'} → ${this.hex(actualTarget)}`);

        // 分岐命令自体の ROB 結果は pc+4（rd 向け）
        this.rob[robIdx]!.status = 'done';
        this.rob[robIdx]!.result = result.value;

        if (!correct) {
          this.squash(robIdx, instr, actualTarget);
          return; // squash 後、このサイクルの残りの execute は打ち切り
        }
        // 正预测: PC はフェッチ時に Already 更新済み
        continue;
      }

      // ストア確定
      if (instr.isStore && result.storeAddr !== undefined && result.storeValue !== undefined) {
        this.cache.commitStore(result.storeAddr, result.storeValue);
      }

      // CDB: 物理レジスタ書き込み
      if (physDst !== null) {
        this.physVal[physDst] = result.value;
        this.physReady[physDst] = true;
        this.pushEvent('WRITEBACK', instr.id, `writeback phys[${physDst}] = ${result.value}`);
      }

      // ROB 完了マーク
      this.rob[robIdx]!.status = 'done';
      this.rob[robIdx]!.result = result.value;
    }

    this.inflight = stillRunning;
  }

  private findRsItem(instrId: number): RsItem | undefined {
    // RS から消えた後でも解決できるよう、inflight 情報には持たせない。
    // dispatch 時のタグを再計算するinsteadに、RSエントリを直接参照。
    return this.rs.find((e) => e.instr.id === instrId);
  }

  // ── Squash: 分岐誤予測時のロールバック ───────────────────

  private squash(robIdx: number, branchInstr: Instr, target: number): void {
    const cp = this.checkpoints.get(branchInstr.id);

    if (cp !== undefined) {
      // チェックポイント以降に確保した物理レジスタを解放
      for (let i = cp.allocLogLen; i < this.allocLog.length; i++) {
        const rec = this.allocLog[i];
        this.physReady[rec.phys] = true; // 解放済み = ready（identity値には戻さないが、RAT復元で参照されない）
        this.freeList.push(rec.phys);
      }
      this.allocLog.length = cp.allocLogLen;
      this.rat = [...cp.rat];
    }

    // ROB: branchIdx の次を無効化
    let squashedCount = 0;
    let idx = (robIdx + 1) % ARCH.ROB_SIZE;
    while (idx !== this.robTail) {
      const entry = this.rob[idx];
      if (entry !== null && entry.valid) {
        entry.valid = false;
        entry.status = 'squashed';
        squashedCount++;
      }
      idx = (idx + 1) % ARCH.ROB_SIZE;
    }
    this.robCount -= squashedCount;

    // RS: squash 対象のエントリを削除
    this.rs = this.rs.filter((e) => e.robIdx <= robIdx);

    // 実行中: squash 対象を削除
    this.inflight = this.inflight.filter((e) => e.robIdx <= robIdx);

    // フロントエンドクリア + PC 修正
    this.fetchQ = [];
    this.renameQ = [];
    this.pc = target;

    this.checkpoints.delete(branchInstr.id);

    this.pushEvent('SQUASH', branchInstr.id,
      `squash after ${this.hex(branchInstr.pc)} (${squashedCount} instrs flushed) → ${this.hex(target)}`);
  }

  // ── Commit: ROB 先頭から順序コミット ─────────────────────

  private stepCommit(): void {
    while (this.robCount > 0) {
      const entry = this.rob[this.robHead];
      if (entry === null || !entry.valid) {
        // 無効エントリは回収
        this.rob[this.robHead] = null;
        this.robOldPhys[this.robHead] = null;
        this.robHead = (this.robHead + 1) % ARCH.ROB_SIZE;
        this.robCount--;
        continue;
      }
      if (entry.status !== 'done') break; // 未完了 → ストール

      const { instr, result } = entry;

      // アーキレジスタへ書き戻し
      if (instr.rd !== null && instr.rd !== 0 && result !== null) {
        this.archRegs[instr.rd] = result;
      }

      // 旧物理レジスタ解放
      const old = this.robOldPhys[this.robHead];
      if (old !== null && this.physReady[old]) {
        this.freeList.push(old);
      }

      entry.status = 'committed';
      this.rob[this.robHead] = null;
      this.robOldPhys[this.robHead] = null;
      this.robHead = (this.robHead + 1) % ARCH.ROB_SIZE;
      this.robCount--;
      this.retiredInstrs++;
      this.cycleActivity.commit.push(instr);
      this.lastCommitted = instr;

      this.pushEvent('COMMIT', instr.id, `commit ${instr.text}`);
    }
  }

  // ── 終了判定 ────────────────────────────────────────────

  private checkHalt(): void {
    const pcBeyond = this.pc >= PROGRAM_BASE + this.instrs.length * 4;
    const drained =
      this.inflight.length === 0 &&
      this.robCount === 0 &&
      this.rs.length === 0 &&
      this.fetchQ.length === 0 &&
      this.renameQ.length === 0;

    if (pcBeyond && drained) {
      this.halted = true;
      this.pushEvent('HALT', null, `halt (retired=${this.retiredInstrs}/${this.instrs.length}, cycles=${this.cycle})`);
    }
  }

  // ─────────────────────────────────────────────────────────
  // 外部API
  // ─────────────────────────────────────────────────────────

  /** 実行（最大 maxCycles サイクル） */
  run(maxCycles: number): SimSnapshot {
    let cycles = 0;
    while (!this.halted && cycles < maxCycles) {
      this.step();
      cycles++;
    }
    return this.snapshot();
  }

  /** 可視化用スナップショット */
  snapshot(): SimSnapshot {
    const currentInstr = this.instrs.find((i) => i.pc === this.pc) ?? null;

    const bpuState = this.bpu.getState();

    // パイプラインステージ活動
    const pipelineStages: PipelineStageActivity[] = ARCH.STAGES.map((stage, idx) => {
      // 各ステージは最大 2 命令まで表示（fetchQ/renameQ は幅 2）
      const instrs: Instr[] = [];
      switch (idx) {
        case 0: // Fetch
          instrs.push(...this.fetchQ.slice(0, 2));
          break;
        case 1: // Decode
        case 2: // Rename
          instrs.push(...this.renameQ.slice(0, 2));
          break;
        case 3: // Dispatch
          if (this.lastDispatched !== null) instrs.push(this.lastDispatched);
          break;
        case 4: // Issue
          if (this.lastIssued !== null) instrs.push(this.lastIssued);
          break;
        case 5: // Execute
          instrs.push(...this.inflight.slice(0, 2).map((e) => e.instr));
          break;
        case 6: // Commit
          if (this.lastCommitted !== null) instrs.push(this.lastCommitted);
          break;
      }
      const first = instrs[0] ?? null;
      return {
        stage,
        instrId: first?.id ?? null,
        label: instrs.map((i) => i.text).join(' | '),
        busy: instrs.length > 0,
        // Fetch は I-Cache ミス中（penalty）も「活性中」として点滅させる
        stall: idx === 0 && this.fetchStall > 0,
        ifetchHit: idx === 0 ? this.lastIfetchHit : null,
      };
    });

    // ユニット活動（ALU は 2 スロットまで、他ユニットは 1 スロット）
    const units: UnitActivity[] = [];
    for (const unit of ['ALU', 'MUL', 'LD', 'ST', 'BR'] as UnitType[]) {
      const actives = this.inflight.filter((e) => e.instr.unit === unit);
      const slots = unit === 'ALU' ? 2 : 1;
      for (let s = 0; s < slots; s++) {
        const active = actives[s];
        units.push({
          unit,
          slot: s,
          instrId: active?.instr.id ?? null,
          label: active?.instr.text ?? '',
          busy: active !== undefined,
        });
      }
    }

    // 統計
    const cacheStats = this.cache.getStats();
    const stats: SimStats = {
      cycle: this.cycle,
      retiredInstrs: this.retiredInstrs,
      issuedInstrs: this.issuedInstrs,
      executedInstrs: this.executedInstrs,
      ipc: this.cycle > 0 ? this.retiredInstrs / this.cycle : 0,
      branchPredicts: bpuState.total,
      branchCorrect: bpuState.correct,
      branchAccuracy: this.bpu.getAccuracy(),
      cacheAccesses: cacheStats.accesses,
      cacheHits: cacheStats.hits,
      cacheHitRate: cacheStats.accesses > 0 ? cacheStats.hits / cacheStats.accesses : 0,
      icacheMisses: cacheStats.icacheMisses,
      dcacheMisses: cacheStats.dcacheMisses,
    };

    // 全イベントを返す（ガントチャート等が履歴全体を必要とするため）
    const newEvents = this.events;

    // 物理レジスタ情報
    const physRegs: PhysRegInfo[] = this.physVal.map((v, i) => ({
      value: v,
      writerId: this.physWriter[i],
      pending: !this.physReady[i],
    }));

    // RS スナップショット
    const rsSnapshot: RsEntry[] = this.rs.map((item) => ({
      instr: item.instr,
      unit: item.unit,
      physDst: item.physDst,
      physRs1: item.physRs1,
      physRs2: item.physRs2,
      imm1Ready: item.physRs1 === null || this.physReady[item.physRs1],
      imm2Ready: item.physRs2 === null || this.physReady[item.physRs2],
      status: 'waiting' as const,
      robIdx: item.robIdx,
      instrId: item.instr.id,
    }));

    return {
      cycle: this.cycle,
      halted: this.halted,
      archRegs: [...this.archRegs],
      physRegs,
      rat: { mapping: [...this.rat] },
      freelist: [...this.freeList],
      rob: this.rob.map((e) => (e ? { ...e } : null)),
      robHead: this.robHead,
      robTail: this.robTail,
      rs: rsSnapshot,
      icacheLines: this.cache.getIFetchLines(),
      dcacheLines: this.cache.getLines(),
      lastCacheAccesses: { icache: null, dcache: null },
      branchPredictor: bpuState,
      pipelineStages,
      units,
      cycleActivity: {
        fetch: [...this.cycleActivity.fetch],
        rename: [...this.cycleActivity.rename],
        dispatch: [...this.cycleActivity.dispatch],
        issue: [...this.cycleActivity.issue],
        execute: [...this.cycleActivity.execute],
        commit: [...this.cycleActivity.commit],
      },
      stats,
      events: newEvents,
      program: {
        name: this.programName,
        instrs: this.instrs,
        pc: this.pc,
        currentInstrText: currentInstr?.text ?? '(end)',
      },
    };
  }

  private pushEvent(type: SimEvent['type'], instrId: number | null, message: string): void {
    this.events.push({ cycle: this.cycle, type, instrId, message });
  }

  private hex(addr: number): string {
    return '0x' + (addr >>> 0).toString(16).padStart(8, '0');
  }
}