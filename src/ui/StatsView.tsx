import { SimStats } from '../simulator/core/types';

export function StatsView({ stats }: { stats: SimStats }) {
  return (
    <div className="panel">
      <h2>統計</h2>
      <div className="stats-grid">
        <div className="stat">
          <div className="label">Retired</div>
          <div className="value">{stats.retiredInstrs}</div>
        </div>
        <div className="stat">
          <div className="label">IPC</div>
          <div className="value">{stats.ipc.toFixed(2)}</div>
        </div>
        <div className="stat">
          <div className="label">分岐予測精度</div>
          <div className="value">
            {stats.branchPredicts > 0 ? `${(stats.branchAccuracy * 100).toFixed(0)}%` : '—'}
          </div>
        </div>
        <div className="stat">
          <div className="label">キャッシュヒット率</div>
          <div className="value">
            {stats.cacheAccesses > 0 ? `${(stats.cacheHitRate * 100).toFixed(0)}%` : '—'}
          </div>
        </div>
      </div>
    </div>
  );
}