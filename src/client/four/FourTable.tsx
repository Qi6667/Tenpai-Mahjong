import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  type FourPlayerView,
  type FourSeat,
  type FourView,
} from '../../game/four/types';
import type { FourRoomAction, FourRoomInfo } from '../four-contracts';
import { Tile, tileName } from '../tiles';
import { playTileSound } from '../audio';
import { FourOpponentHand } from './FourOpponentHand';
import { MeldTiles } from '../components/MeldTiles';
import { fourMeldSource } from '../meld-layout';
import { PointCounters, ThousandPointStick } from '../components/PointSticks';
import { ChallengeProgress } from './ChallengeProgress';
import { TeamTray } from './TeamTray';
import { hasRiichiStick, relativeTableSide } from './table-indicators';

const CALL_NAMES = { chi: '吃', pon: '碰', kan: '明杠', ankan: '暗杠', kakan: '加杠' };
function winningTiles(hand: string) {
  return [...hand.matchAll(/([mpsz])([0-9]+)/g)].flatMap((match) =>
    [...match[2]!].map((rank) => `${match[1]}${rank}`),
  );
}
export interface FourBoardProps {
  players: FourPlayerView[];
  me: FourSeat;
  dealer: FourSeat;
  turn: FourSeat | null;
  roundWind: string;
  handNumber: number;
  honba: number;
  riichiPot: number;
  remaining: number;
  doraIndicators: string[];
  round: number;
  animated?: boolean;
  ownHand?: ReactNode;
}
export function FourMelds({ player, players }: { player: FourPlayerView; players: readonly FourPlayerView[] }) {
  return (
    <div className="four-melds">
      {player.melds.map((meld, i) => (
        <MeldTiles key={i} meld={meld} source={fourMeldSource(meld, player, players)} className="four-meld" />
      ))}
    </div>
  );
}
export function FourBoard({
  players,
  me,
  dealer,
  turn,
  roundWind,
  handNumber,
  honba,
  riichiPot,
  remaining,
  doraIndicators,
  round,
  animated = true,
  ownHand,
}: FourBoardProps) {
  const observer = players.find((p) => p.seat === me) ?? players[0]!;
  const rel = (player: FourPlayerView) => relativeTableSide(player, observer);
  const rotation = [0, 270, 180, 90];
  return (
    <div className="four-board">
      <aside className="four-dora" aria-label="宝牌指示牌与点棒计数">
        <span>宝牌指示牌</span>
        <div>
          {Array.from({ length: 5 }, (_, i) => (
            <Tile key={i} code={doraIndicators[i]} back={!doraIndicators[i]} small />
          ))}
        </div>
        <PointCounters honba={honba} riichiPot={riichiPot} />
      </aside>
      <div className="four-center" aria-label="场风、座风与剩余牌数">
        <TeamTray players={players} observer={observer} />
        <div className="four-center-info">
          <b>
            {roundWind}
            {handNumber}局
          </b>
          <span>余 {remaining}</span>
        </div>
        {players.map((player) => (
          <div
            key={player.seat}
            className={`four-wind four-wind-${rel(player)} ${player.seat === turn ? 'four-wind-active' : ''} ${player.seat === dealer ? 'four-wind-dealer' : ''}`}
          >
            <b>{player.wind}</b>
            <small>{player.score.toLocaleString()}</small>
          </div>
        ))}
        {players.filter((player) => hasRiichiStick(player, riichiPot)).map((player) => (
          <div key={player.seat} className={`four-tray-riichi four-tray-riichi-${rel(player)}`}
            data-riichi-seat={player.seat} data-table-side={rel(player)}
            role="img" aria-label={`${player.name}的千点立直棒`}>
            <ThousandPointStick />
          </div>
        ))}
      </div>
      {players.map((player) => {
        const side = rel(player);
        return (
          <div
            key={player.seat}
            className={`four-river four-river-${side}`}
            data-four-river={player.seat}
            aria-label={`${player.name}的牌河`}
          >
            <div>
              {player.river.map((discard, i) => (
                <span
                  key={i}
                  data-four-discard={i}
                  className={discard.called ? 'four-called' : ''}
                  title={`${tileName(discard.tile)}${discard.riichi ? ' · 立直' : ''}${discard.called ? ' · 已鸣牌' : ''}`}
                >
                  <Tile code={discard.tile} small rotated={discard.riichi} />
                </span>
              ))}
            </div>
          </div>
        );
      })}
      {players
        .filter((player) => player.seat !== me)
        .map((player) => {
          const side = rel(player);
          return (
            <section
              className={`four-player four-player-${side}`}
              key={player.seat}
              aria-label={`${player.name}的座位`}
            >
              <div className={`four-badge ${turn === player.seat ? 'four-badge-active' : ''}`} data-team={player.team}>
                <b>{player.name}</b>
                <span>
                  {player.wind} · {player.score.toLocaleString()}
                  {player.team !== null && ` · ${player.team === 0 ? '甲' : '乙'}队`}
                  {player.riichi && ' · 立直'}
                </span>
              </div>
              <div className="four-player-cards">
                <FourOpponentHand
                  player={player}
                  round={round}
                  rotation={rotation[side]!}
                  animated={animated}
                />
                <FourMelds player={player} players={players} />
              </div>
            </section>
          );
        })}
      {ownHand && <div className="four-replay-own">{ownHand}</div>}
    </div>
  );
}
function readShortcuts() {
  try {
    const value = JSON.parse(localStorage.getItem('tenpai.four.shortcuts') ?? '{}');
    return { noCalls: value.noCalls === true, autoWin: value.autoWin === true };
  } catch {
    return { noCalls: false, autoWin: false };
  }
}
export function FourTable({
  view,
  room,
  onAction,
  pending,
  now,
  sound,
  onReturn,
}: {
  view: FourView;
  room: FourRoomInfo;
  onAction: (action: FourRoomAction) => Promise<void>;
  pending: boolean;
  now: number;
  sound: boolean;
  onReturn: () => void;
}) {
  const me = view.players[view.me];
  const [selected, setSelected] = useState<number | null>(null);
  const [riichi, setRiichi] = useState(false);
  const [shortcuts, setShortcuts] = useState(readShortcuts);
  const [preview, setPreview] = useState<{ event: number; player: FourPlayerView } | null>(null);
  const attempted = useRef('');
  const sending = useRef(false);
  const previous = useRef({
    round: view.round,
    rivers: view.players.map((player) => player.river.length),
  });
  const soundedOwn = useRef<number | null>(null);
  const end = view.phase === 'roundEnd' || view.phase === 'matchEnd';
  useEffect(() => {
    setSelected(null);
    setRiichi(false);
    setPreview(null);
  }, [view.round, view.eventId]);
  useEffect(() => {
    const old = previous.current;
    if (old.round === view.round)
      view.players.forEach((player) => {
        if (player.river.length > old.rivers[player.seat]!) {
          if (player.seat === view.me && soundedOwn.current === player.river.length)
            soundedOwn.current = null;
          else playTileSound(sound);
        }
      });
    previous.current = {
      round: view.round,
      rivers: view.players.map((player) => player.river.length),
    };
  }, [view.players, view.round, view.me, sound]);
  useEffect(() => {
    try {
      localStorage.setItem('tenpai.four.shortcuts', JSON.stringify(shortcuts));
    } catch {
      /* Optional. */
    }
  }, [shortcuts]);
  useEffect(() => {
    if (pending || end) return;
    const type =
      shortcuts.autoWin && view.actions.canTsumo
        ? 'tsumo'
        : shortcuts.autoWin && view.actions.canRon
          ? 'ron'
          : shortcuts.noCalls && view.actions.canPass && !view.actions.canRon
            ? 'pass'
            : null;
    if (!type) return;
    const key = `${view.round}:${view.eventId}:${view.deadline}:${type}`;
    if (attempted.current === key) return;
    const timer = window.setTimeout(() => {
      attempted.current = key;
      void onAction({ type });
    }, 100);
    return () => window.clearTimeout(timer);
  }, [view, pending, end, shortcuts, onAction]);
  const discard = useCallback(
    async (index: number) => {
      if (
        sending.current ||
        pending ||
        !view.actions.discardIndices.includes(index) ||
        (riichi && !view.actions.riichiIndices.includes(index)) ||
        !me.hand
      )
        return;
      sending.current = true;
      const tile = me.hand[index]!;
      const hand = me.hand.filter((_, i) => i !== index);
      setPreview({
        event: view.eventId,
        player: {
          ...me,
          hand,
          concealedCount: hand.length,
          drawnIndex: null,
          river: [
            ...me.river,
            { tile, fromIndex: index, tsumogiri: me.drawnIndex === index, riichi, called: false },
          ],
        },
      });
      setSelected(null);
      soundedOwn.current = me.river.length + 1;
      playTileSound(sound);
      try {
        await onAction({ type: 'discard', index, riichi });
      } finally {
        sending.current = false;
        setPreview(null);
      }
    },
    [pending, view.actions, view.eventId, me, riichi, onAction, sound],
  );
  const shownMe = preview?.event === view.eventId ? preview.player : me;
  const players = view.players.map((player) => (player.seat === view.me ? shownMe : player));
  const seconds =
    view.deadline === null ? null : Math.max(0, Math.ceil((view.deadline - now) / 1000));
  const permitted = riichi ? view.actions.riichiIndices : view.actions.discardIndices;
  const handOrder = Array.from({ length: shownMe.hand?.length ?? 0 }, (_, i) => i);
  if (shownMe.drawnIndex !== null && handOrder.includes(shownMe.drawnIndex)) {
    handOrder.splice(handOrder.indexOf(shownMe.drawnIndex), 1);
    handOrder.push(shownMe.drawnIndex);
  }
  return (
    <main className={`four-table-root${view.mode === 'challenge' ? ' four-table-challenge' : ''}`}>
      <FourBoard {...view} players={players} />
      <aside className="four-shortcuts" aria-label="快捷设置">
        <button
          role="switch"
          aria-checked={shortcuts.noCalls}
          onClick={() => setShortcuts((p) => ({ ...p, noCalls: !p.noCalls }))}
        >
          不吃碰杠 <small>{shortcuts.noCalls ? '开' : '关'}</small>
        </button>
        <button
          role="switch"
          aria-checked={shortcuts.autoWin}
          onClick={() => setShortcuts((p) => ({ ...p, autoWin: !p.autoWin }))}
        >
          自动胡牌 <small>{shortcuts.autoWin ? '开' : '关'}</small>
        </button>
      </aside>
      {view.mode === 'challenge' && <ChallengeProgress challenge={view.challenge} />}
      <div className="four-action-area">
        <div className="four-my-badge" data-team={me.team}>
          <b>{me.name}</b>
          <span>
            {me.wind} · {me.score.toLocaleString()} 点
            {me.team !== null && ` · ${me.team === 0 ? '甲' : '乙'}队`}
            {me.riichi && ' · 立直'}
          </span>
        </div>
        <div className="four-actions" aria-label="对局操作">
          {!end && (
            <span className="four-turn-info">
              {view.phase === 'response'
                ? '响应弃牌'
                : view.turn === view.me
                  ? '轮到你出牌'
                  : `等待${view.turn === null ? '玩家' : view.players[view.turn].name}`}
              {seconds !== null && (
                <time className={seconds <= 5 ? 'urgent' : ''} role="timer">
                  {seconds} 秒
                </time>
              )}
            </span>
          )}
          {!end && (
            <>
              <button
                className="button button-primary"
                disabled={pending || selected === null || !permitted.includes(selected)}
                onClick={() => selected !== null && void discard(selected)}
              >
                打出
              </button>
              {view.actions.riichiIndices.length > 0 && (
                <button
                  className={`button ${riichi ? 'button-primary' : ''}`}
                  disabled={pending}
                  aria-pressed={riichi}
                  onClick={() => {
                    setRiichi(!riichi);
                    setSelected(null);
                  }}
                >
                  立直{riichi ? ' · 选牌' : ''}
                </button>
              )}
              {view.actions.canTsumo && (
                <button
                  className="button button-primary"
                  disabled={pending}
                  onClick={() => void onAction({ type: 'tsumo' })}
                >
                  自摸
                </button>
              )}
              {view.actions.canRon && (
                <button
                  className="button button-primary"
                  disabled={pending}
                  onClick={() => void onAction({ type: 'ron' })}
                >
                  荣和
                </button>
              )}
              {[
                ...view.actions.calls.map((option) => ({ option, type: 'call' as const })),
                ...view.actions.kans.map((option) => ({ option, type: 'kan' as const })),
              ].map(({ option, type }) => (
                <button
                  key={`${type}:${option.id}`}
                  className="button four-call-option"
                  disabled={pending}
                  onClick={() => void onAction({ type, option: option.id })}
                >
                  {CALL_NAMES[option.type]}
                  <span>
                    {option.tiles.map((tile, i) => (
                      <Tile key={i} code={tile} tiny />
                    ))}
                  </span>
                </button>
              ))}
              {view.actions.canPass && (
                <button
                  className="button"
                  disabled={pending}
                  onClick={() => void onAction({ type: 'pass' })}
                >
                  跳过
                </button>
              )}
              {view.actions.canAbort && (
                <button
                  className="button"
                  disabled={pending}
                  onClick={() => void onAction({ type: 'abort' })}
                >
                  九种九牌流局
                </button>
              )}
            </>
          )}
        </div>
        <div className="four-my-hand" aria-label="你的手牌">
          <div className="four-my-concealed">
            {handOrder.map((i) => (
              <Tile
                key={i}
                code={shownMe.hand![i]}
                drawn={shownMe.drawnIndex === i}
                selected={selected === i}
                muted={!end && !permitted.includes(i)}
                disabled={pending || end || !permitted.includes(i)}
                label={`${tileName(shownMe.hand![i]!)}，单击选中或取消，双击打出`}
                onClick={() => setSelected((current) => (current === i ? null : i))}
                onDoubleClick={() => void discard(i)}
              />
            ))}
          </div>
          <FourMelds player={shownMe} players={view.players} />
        </div>
        {!end && <small className="four-hand-help">单击选中／取消 · 双击打出 · 超时自动摸切</small>}
      </div>
      {end && (
        <div
          className="four-result"
          role="dialog"
          aria-modal="false"
          aria-label={view.phase === 'matchEnd' ? '整场结果' : '本局结果'}
        >
          <h2>{view.matchResult?.message ?? view.result?.message ?? '本局结束'}</h2>
          {view.result?.wins.map((win) => (
            <div key={win.seat} className="four-win-result">
              <b>
                {view.players[win.seat].name} · {win.from === null ? '自摸' : '荣和'} ·{' '}
                {win.points.toLocaleString()} 点
              </b>
              <div className="four-winning-hand">
                {winningTiles(win.hand).map((tile, i) => (
                  <Tile code={tile} small key={i} />
                ))}
              </div>
              <p>
                {win.yaku.map((yaku) => `${yaku.name} ${yaku.han}番`).join(' · ')}
                {win.yakuman ? ` · ${win.yakuman}倍役满` : ` · ${win.fu}符${win.han}番`}
              </p>
              {win.uraIndicators.length > 0 && (
                <div className="four-result-ura">
                  里宝牌指示牌
                  {win.uraIndicators.map((tile, i) => (
                    <Tile code={tile} tiny key={i} />
                  ))}
                </div>
              )}
            </div>
          ))}
          <div className="four-result-scores">
            {view.players.map((player) => (
              <div key={player.seat}>
                <b>{player.name}</b>
                <span>{player.score.toLocaleString()}</span>
                {view.result && (
                  <small>
                    {view.result.delta[player.seat] >= 0 ? '+' : ''}
                    {view.result.delta[player.seat]}
                  </small>
                )}
              </div>
            ))}
          </div>
          {view.matchResult?.teamScores && (
            <p>
              甲队 {view.matchResult.teamScores[0].toLocaleString()} 点 · 乙队{' '}
              {view.matchResult.teamScores[1].toLocaleString()} 点
            </p>
          )}
          {view.phase === 'roundEnd' && view.actions.canNext && (
            <button
              className="button button-primary"
              disabled={pending}
              onClick={() => void onAction({ type: 'next' })}
            >
              掷骰下一局
            </button>
          )}
          {view.phase === 'roundEnd' && !view.actions.canNext && (
            <p className="empty-note">等待下一局庄家 {view.players[view.nextDealer].name} 掷骰。</p>
          )}
          {view.phase === 'matchEnd' && (
            <>
              <button className="button button-outline" disabled={pending} onClick={onReturn}>
                返回界面
              </button>
              <button
                className="button button-primary"
                disabled={pending || room.hostSeat !== room.seat}
                title={room.hostSeat !== room.seat ? '等待房主重新开局' : undefined}
                onClick={() => void onAction({ type: 'rematch' })}
              >
                重新开局
              </button>
            </>
          )}
        </div>
      )}
    </main>
  );
}
