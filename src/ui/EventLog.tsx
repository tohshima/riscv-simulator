import { useEffect, useRef } from 'react';
import { SimEvent } from '../simulator/core/types';

const CLASS_MAP: Record<string, string> = {
  COMMIT: 'commit',
  SQUASH: 'squash',
  BRANCH_MISPREDICT: 'squash',
  CACHE_MISS: 'cache-miss',
  BRANCH_PREDICT: 'branch',
  ISSUE: 'issue',
};

export function EventLog({ events }: { events: SimEvent[] }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [events.length]);

  return (
    <div className="panel">
      <h2>イベントログ（直近 200 件 / 全 {events.length} 件）</h2>
      <div className="event-log" ref={ref}>
        {events.slice(-200).map((ev, i) => (
          <div key={`${ev.cycle}-${i}`} className={`ev ${CLASS_MAP[ev.type] ?? ''}`}>
            <span className="cy">c{ev.cycle}</span>
            {ev.message}
          </div>
        ))}
      </div>
    </div>
  );
}