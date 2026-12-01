import type { GameView } from '../../game/types';
export { HundredPointStick } from './PointSticks';

export function CenterTray({
  view,
}: {
  view: Pick<GameView, 'me' | 'dealer' | 'turn' | 'remaining'>;
}) {
  const eastIsMine = view.me === view.dealer;
  const winds = eastIsMine
    ? { bottom: '東', right: '南', top: '西', left: '北' }
    : { bottom: '西', right: '北', top: '東', left: '南' };
  return (
    <div className="center-tray" role="group" aria-label="中央托盘与座位方向">
      {(['bottom', 'right', 'top', 'left'] as const).map((side) => (
        <span
          key={side}
          className={`tray-wind tray-wind-${side} ${
            (side === 'bottom' && view.turn === view.me) ||
            (side === 'top' && view.turn !== view.me)
              ? 'tray-wind-active'
              : ''
          }`}
          aria-label={`${winds[side]}位${winds[side] === '東' ? '，庄家' : ''}`}
        >
          {winds[side]}
        </span>
      ))}
      <div className="tray-round-status">
        <strong>东局</strong>
        <span>
          余 <b>{view.remaining}</b>
        </span>
      </div>
    </div>
  );
}

