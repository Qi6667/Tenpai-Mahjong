import { useEffect, useState } from 'react';
import type { Snapshot, RoomAction } from '../contracts';

export function WaitingRoom({
  snapshot,
  onAction,
  pending,
  onShare,
}: {
  snapshot: Snapshot;
  onAction: (action: RoomAction) => Promise<void>;
  pending: boolean;
  onShare: () => void;
}) {
  const room = snapshot.room;
  const isHost = room.seat === room.hostSeat;
  const [minutes, setMinutes] = useState(room.durationMinutes);
  const [redFives, setRedFives] = useState(room.redFives ?? true);
  useEffect(() => setMinutes(room.durationMinutes), [room.durationMinutes]);
  useEffect(() => setRedFives(room.redFives ?? true), [room.redFives]);
  const settingsChanged = minutes !== room.durationMinutes || redFives !== (room.redFives ?? true);
  return (
    <main className="waiting-main">
      <h1>双人麻将 · 1 号房</h1>
      <div className="waiting-seats">
        {[0, 1].map((seat) => {
          const player = room.players.find((player) => player.seat === seat);
          return (
            <div key={seat} className={'waiting-seat' + (player ? ' occupied' : '')}>
              <b>{player?.name ?? '等待玩家'}</b>
              <small>
                {player
                  ? (seat === room.hostSeat ? '房主' : '玩家') +
                    (seat === room.seat ? ' · 你' : '') +
                    (player.connected ? ' · 在线' : ' · 暂时离线')
                  : '分享同一链接即可加入'}
              </small>
            </div>
          );
        })}
      </div>
      <div className="waiting-controls">
        <form
          className="settings-form"
          onSubmit={(event) => {
            event.preventDefault();
            void onAction({ type: 'configure', durationMinutes: minutes, redFives });
          }}
        >
          <label className="setting-field" htmlFor="duration">
            <span>整场限时</span>
            <select
              id="duration"
              value={minutes}
              disabled={!isHost || pending}
              onChange={(event) => setMinutes(Number(event.target.value))}
            >
              {Array.from(new Set([5, 15, 30, 45, 60, 90, 120, 180, room.durationMinutes]))
                .sort((a, b) => a - b)
                .map((value) => (
                  <option value={value} key={value}>
                    {value} 分钟
                  </option>
                ))}
            </select>
          </label>
          <label className="setting-field" htmlFor="red-fives">
            <span>赤牌</span>
            <select
              id="red-fives"
              className="red-fives-toggle"
              value={redFives ? 'yes' : 'no'}
              disabled={!isHost || pending}
              onChange={(event) => setRedFives(event.target.value === 'yes')}
            >
              <option value="yes">有赤：五万、五筒、五索各 1 张</option>
              <option value="no">无赤</option>
            </select>
          </label>
          {isHost && (
            <button
              className="button button-outline"
              type="submit"
              disabled={pending || !settingsChanged}
            >
              保存设置
            </button>
          )}
        </form>
        <p className="room-setting-summary">
          到点后本局打完再结算。关闭页面可重新打开链接回到原座位；点击「离席」会释放座位。
        </p>
        <div className="waiting-actions">
          <button
            className="button button-primary"
            onClick={() => void onAction({ type: 'start' })}
            disabled={!isHost || room.players.length < 2 || pending || settingsChanged}
          >
            {!isHost
              ? '等待房主开局'
              : room.players.length < 2
                ? '等待第二位玩家'
                : settingsChanged
                  ? '请先保存设置'
                  : '掷骰开局'}
          </button>
          <button className="button button-outline" onClick={onShare}>
            复制邀请链接
          </button>
        </div>
      </div>
    </main>
  );
}
