import { useEffect, useState } from 'react';
import type { FourRoomAction, FourSnapshot } from '../four-contracts';
import type { FourMode } from '../../game/four/types';

export const FOUR_MODE_NAMES: Record<FourMode, string> = {
  standard: '常规麻将',
  team: '组队麻将',
  challenge: '闯关麻将',
};

const FOUR_MODE_ART: Record<FourMode, string> = {
  standard: '/art/waiting-standard-kokushi-v4.webp',
  team: '/art/lobby-four-players.webp',
  challenge: '/art/waiting-challenge-five-yaku-v2.webp',
};

export function FourWaitingRoom({
  snapshot,
  pending,
  onAction,
  onShare,
}: {
  snapshot: FourSnapshot;
  pending: boolean;
  onAction: (action: FourRoomAction) => Promise<void>;
  onShare: () => void;
}) {
  const { room } = snapshot;
  const [length, setLength] = useState(room.roundLength);
  const [seconds, setSeconds] = useState<number>(room.thinkingSeconds);
  useEffect(() => {
    setLength(room.roundLength);
    setSeconds(room.thinkingSeconds);
  }, [room.roundLength, room.thinkingSeconds]);
  const host = room.hostSeat === room.seat;
  const changed = length !== room.roundLength || seconds !== room.thinkingSeconds;
  return (
    <main className="four-waiting">
      <figure className="four-waiting-art" aria-hidden="true">
        <img
          className={room.mode === 'team' ? undefined : 'ink-line-art'}
          src={FOUR_MODE_ART[room.mode]}
          alt=""
        />
      </figure>
      <section className="four-waiting-info">
        <span className="eyebrow">友人入座</span>
        <h1>{FOUR_MODE_NAMES[room.mode]}</h1>
        <div className="four-seats">
          {[0, 1, 2, 3].map((seat) => {
            const player = room.players.find((item) => item.seat === seat);
            return (
              <div key={seat} className={player ? 'occupied' : ''}>
                <span>玩家 {seat + 1}</span>
                <b>{player?.name ?? '等待入座'}</b>
                <small>
                  {player
                    ? `${seat === room.hostSeat ? '房主 · ' : ''}${seat === room.seat ? '你 · ' : ''}${player.connected ? '在线' : '暂时离线'}`
                    : '分享链接邀请友人'}
                </small>
              </div>
            );
          })}
        </div>
        {room.mode === 'standard' ? (
          <form
            className="four-settings"
            onSubmit={(event) => {
              event.preventDefault();
              if (host && changed && !pending)
                void onAction({ type: 'configure', roundLength: length, thinkingSeconds: seconds });
            }}
          >
            <label>
              对局场次
              <select
                disabled={!host || pending}
                value={length}
                onChange={(event) => setLength(event.target.value as 'east' | 'south')}
              >
                <option value="east">东风场</option>
                <option value="south">南风场（半庄）</option>
              </select>
            </label>
            <label>
              思考时间
              <select
                disabled={!host || pending}
                value={seconds}
                onChange={(event) => setSeconds(Number(event.target.value))}
              >
                {[20, 30, 40, 60].map((n) => (
                  <option key={n} value={n}>
                    {n} 秒
                  </option>
                ))}
              </select>
            </label>
            {host && (
              <button className="button button-outline" disabled={pending || !changed}>
                保存设置
              </button>
            )}
          </form>
        ) : (
          <p className="four-rule-note">
            {room.mode === 'team'
              ? '两两组队，队友相邻。半庄结束比较队伍总分；任一队员被击飞，该队落败。'
              : '两两组队，轮流坐庄，始终为东风场。胡出三暗刻、一气通贯、三色同顺、七对子、混全带幺九，先完成五关的队伍获胜；被击飞则落败。'}
          </p>
        )}
        <div className="four-waiting-actions">
          <button
            className="button button-primary"
            disabled={!host || pending || room.players.length !== 4 || changed}
            onClick={() => void onAction({ type: 'start' })}
          >
            {host ? '掷骰开局' : '等待房主开局'}
          </button>
          <button className="button button-outline" onClick={onShare}>
            分享链接
          </button>
        </div>
        {room.players.length < 4 && (
          <p className="empty-note">还需 {4 - room.players.length} 位友人入座。</p>
        )}
      </section>
    </main>
  );
}
