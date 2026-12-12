// ─────────────────────────────────────────────────────────────
// シミュレーション制御フック
// Machine を ref で保持し、サイクル毎に snapshot を React state へ流す
// ─────────────────────────────────────────────────────────────

import { useCallback, useEffect, useRef, useState } from 'react';
import { Machine } from '../simulator/core/machine';
import { assemble } from '../simulator/core/assembler';
import { SAMPLE_PROGRAMS, SampleProgram } from '../simulator/programs/sample_programs';
import { SimSnapshot } from '../simulator/core/types';

export interface SimulationState {
  snapshot: SimSnapshot | null;
  playing: boolean;
  /** cycles per second（再生速度） */
  speed: number;
  programName: string;
  error: string | null;
}

const DEFAULT_SPEED = 8;

export function useSimulation() {
  const machineRef = useRef<Machine | null>(null);
  const [snapshot, setSnapshot] = useState<SimSnapshot | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(DEFAULT_SPEED);
  const [programName, setProgramName] = useState(SAMPLE_PROGRAMS[0].name);
  const [error, setError] = useState<string | null>(null);

  const loadSource = useCallback((name: string, source: string) => {
    try {
      // アセンブラのエラーを早期に検出
      assemble(source);
      const m = new Machine();
      m.loadProgram(name, source);
      machineRef.current = m;
      setProgramName(name);
      setSnapshot(m.snapshot());
      setError(null);
      setPlaying(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPlaying(false);
    }
  }, []);

  const loadSample = useCallback(
    (p: SampleProgram) => loadSource(p.name, p.source),
    [loadSource],
  );

  const loadInitial = useCallback(() => {
    loadSource(SAMPLE_PROGRAMS[0].name, SAMPLE_PROGRAMS[0].source);
  }, [loadSource]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  // 1 サイクル実行
  const stepOnce = useCallback(() => {
    const m = machineRef.current;
    if (!m || snapshot?.halted) return;
    m.step();
    setSnapshot(m.snapshot());
  }, [snapshot?.halted]);

  // 再生ループ: speed (cps) に合わせて setInterval
  useEffect(() => {
    if (!playing) return;
    const interval = 1000 / speed;
    const id = window.setInterval(() => {
      const m = machineRef.current;
      if (!m) return;
      m.step();
      const snap = m.snapshot();
      setSnapshot(snap);
      if (snap.halted) setPlaying(false);
    }, interval);
    return () => window.clearInterval(id);
  }, [playing, speed]);

  const togglePlay = useCallback(() => {
    if (snapshot?.halted) return;
    setPlaying((p) => !p);
  }, [snapshot?.halted]);

  const reset = useCallback(() => {
    setPlaying(false);
    loadInitial();
  }, [loadInitial]);

  return {
    snapshot,
    playing,
    speed,
    programName,
    error,
    samples: SAMPLE_PROGRAMS,
    setSpeed,
    loadSample,
    loadSource,
    stepOnce,
    togglePlay,
    reset,
  };
}