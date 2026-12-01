import type { FourPlayerView } from '../../game/four/types';
import { relativeTableSide } from './table-indicators';

const TRIANGLES = ['0,100 100,100 50,50', '100,0 100,100 50,50', '0,0 100,0 50,50', '0,0 0,100 50,50'];

export function TeamTray({ players, observer }: { players: readonly FourPlayerView[]; observer: FourPlayerView }) {
  if (players.some((player) => player.team === null)) return null;
  const sides = players.map((player) => ({ player, side: relativeTableSide(player, observer) }));
  const teamAt = (side: number) => sides.find((entry) => entry.side === side)!.player.team;
  return (
    <svg className="four-tray-teams" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {sides.map(({ player, side }) => (
        <polygon key={player.seat} points={TRIANGLES[side]} data-team={player.team}
          data-table-side={side} fill={`var(--team-${player.team === 0 ? 'deep' : 'light'}-green)`} />
      ))}
      <path d={teamAt(0) === teamAt(1) ? 'M0 0L100 100' : 'M0 100L100 0'} />
    </svg>
  );
}
