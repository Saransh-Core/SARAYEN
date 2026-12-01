import { BellOff } from 'lucide-react';

export function EmptyNotices() {
  return (
    <div className="notices-empty">
      <BellOff size={22} strokeWidth={1.5} aria-hidden />
      <b>All caught up</b>
      <small>Nothing needs your attention right now.</small>
    </div>
  );
}
