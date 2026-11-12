import { useEffect, useState } from 'react';
import type { Snapshot, RoomAction } from '../contracts';
import { Icon } from '../components/Chrome';

export function WaitingRoom({
  snapshot,
  onAction,
  pending,
  onShare,
}: {
  snapshot: Snapshot;
  onAction: (a: RoomAction) => Promise<void>;
  pending: boolean;
  onShare: () => void;
}) {
  const room = snapshot.room,
    isHost = room.seat === room.hostSeat;
  const [minutes, setMinutes] = useState(room.durationMinutes);
  useEffect(() => setMinutes(room.durationMinutes), [room.durationMinutes]);
  return (
    <main className="waiting-main">
      <span className="eyebrow">ROOM 01 · 双人麻将</span>
      <h1>
        空一席，
        <br />
        等一个对手。
      </h1>
      <p>链接发给朋友，下一局就能开始。</p>
      <div className="waiting-seats">
        {[0, 1].map((seat) => {
          const p = room.players.find((p) => p.seat === seat);
          return (
            <div key={seat} className={`waiting-seat ${p ? 'occupied' : ''}`}>
              <span className="seat-wind">{seat === 0 ? '東' : '西'}</span>
              <span className="seat-avatar">{p ? p.name.slice(0, 1) : '待'}</span>
              <b>{p?.name ?? '等待友人入座'}</b>
              <small>
                {p
                  ? seat === room.hostSeat
                    ? '房主 · 设置对局时间'
                    : '已入座 · 等待开始'
                  : '分享链接，即可加入'}
              </small>
              <span className="seat-indicator">{p ? 'READY' : 'WAITING'}</span>
            </div>
          );
        })}
      </div>
      <div className="waiting-controls">
        <div>
          <label htmlFor="duration">整场限时</label>
          <select
            id="duration"
            value={minutes}
            disabled={!isHost || pending}
            onChange={(e) => setMinutes(Number(e.target.value))}
          >
            {[15, 30, 45, 60, 90, 120].map((m) => (
              <option value={m} key={m}>
                {m} 分钟
              </option>
            ))}
          </select>
          {isHost && minutes !== room.durationMinutes && (
            <button
              className="text-button"
              disabled={pending}
              onClick={() => onAction({ type: 'configure', durationMinutes: minutes })}
            >
              确认时间
            </button>
          )}
        </div>
        <p>已开局的一局，在限时结束后仍会打完。</p>
        <button
          className="button button-primary"
          onClick={() => onAction({ type: 'start' })}
          disabled={
            !isHost || room.players.length < 2 || pending || minutes !== room.durationMinutes
          }
        >
          {!isHost
            ? '等待房主掷骰开局'
            : room.players.length < 2
              ? '等待第二位玩家'
              : '掷骰 · 开局'}
          <Icon name="arrow" />
        </button>
        <button className="button button-outline" onClick={onShare}>
          <Icon name="share" /> 复制邀请链接
        </button>
      </div>
    </main>
  );
}
