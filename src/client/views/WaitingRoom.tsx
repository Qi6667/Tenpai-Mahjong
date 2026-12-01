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
  const [targetScore, setTargetScore] = useState(String(room.targetScore ?? 30000));
  const [discardTimeout, setDiscardTimeout] = useState(room.discardTimeoutSeconds ?? 20);
  useEffect(() => setMinutes(room.durationMinutes), [room.durationMinutes]);
  useEffect(() => setTargetScore(String(room.targetScore ?? 30000)), [room.targetScore]);
  useEffect(
    () => setDiscardTimeout(room.discardTimeoutSeconds ?? 20),
    [room.discardTimeoutSeconds],
  );
  const points = Number(targetScore);
  const validScore =
    /^\d+$/.test(targetScore) && Number.isInteger(points) && points >= 1000 && points <= 1000000;
  const settingsChanged =
    minutes !== room.durationMinutes ||
    points !== (room.targetScore ?? 30000) ||
    discardTimeout !== (room.discardTimeoutSeconds ?? 20);
  return (
    <main className="waiting-main waiting-art-main">
      <figure className="waiting-scene" aria-hidden="true">
        <img
          className="ink-line-art"
          src="/art/waiting-two-players-v2.webp"
          alt=""
          width="1254"
          height="1254"
        />
      </figure>
      <section className="waiting-information" aria-label="双人麻将入座">
        <div className="waiting-heading">
          <span>友人入座</span>
          <h1>双人麻将</h1>
        </div>
        <div className="waiting-seats">
          {[0, 1].map((seat) => {
            const player = room.players.find((player) => player.seat === seat);
            return (
              <div key={seat} className={'waiting-seat' + (player ? ' occupied' : '')}>
                <span className="waiting-seat-label">玩家 {seat + 1}</span>
                <div>
                  <b>{player?.name ?? '等待玩家'}</b>
                  <small>
                    {player
                      ? (seat === room.hostSeat ? '房主' : '玩家') +
                        (seat === room.seat ? ' · 你' : '') +
                        (player.connected ? ' · 在线' : ' · 暂时离线')
                      : '分享同一链接即可加入'}
                  </small>
                </div>
              </div>
            );
          })}
        </div>
        <form
          className="settings-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (isHost && validScore && !pending)
              void onAction({
                type: 'configure',
                durationMinutes: minutes,
                targetScore: points,
                discardTimeoutSeconds: discardTimeout,
              });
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
          <label className="setting-field" htmlFor="target-score">
            <span>目标点数</span>
            <input
              id="target-score"
              type="number"
              inputMode="numeric"
              min={1000}
              max={1000000}
              step={1}
              required
              value={targetScore}
              disabled={!isHost || pending}
              aria-invalid={!validScore || undefined}
              title="输入 1,000–1,000,000 之间的整数，默认 30,000 点"
              onChange={(event) => setTargetScore(event.target.value)}
            />
          </label>
          <label className="setting-field" htmlFor="discard-timeout">
            <span>出牌限时</span>
            <select
              id="discard-timeout"
              value={discardTimeout}
              disabled={!isHost || pending}
              onChange={(event) =>
                setDiscardTimeout(Number(event.target.value) as 20 | 30 | 40 | 60)
              }
            >
              {[20, 30, 40, 60].map((seconds) => (
                <option key={seconds} value={seconds}>
                  {seconds} 秒
                </option>
              ))}
            </select>
          </label>
          {isHost && (
            <button
              className="button button-outline waiting-save"
              type="submit"
              disabled={pending || !settingsChanged || !validScore}
            >
              保存设置
            </button>
          )}
        </form>
        <div className="waiting-actions">
          <button
            className="button button-primary"
            onClick={() => void onAction({ type: 'start' })}
            disabled={
              !isHost || room.players.length < 2 || pending || settingsChanged || !validScore
            }
          >
            {!isHost
              ? '等待房主开局'
              : room.players.length < 2
                ? '等待第二位玩家'
                : settingsChanged || !validScore
                  ? '请先保存设置'
                  : '掷骰开局'}
          </button>
          <button className="text-button waiting-share" onClick={onShare}>
            分享链接
          </button>
        </div>
        <p className="room-setting-summary">
          达到目标点数即结束整场；限时到后打完本局。对局中主动离席判负。
        </p>
      </section>
    </main>
  );
}
