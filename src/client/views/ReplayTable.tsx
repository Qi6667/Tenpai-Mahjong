import { useEffect, useMemo, useState } from 'react';
import type { Player, Seat } from '../../game/types';
import type { ReplayRound } from '../../game/replay-types';
import {
  buildReplayFrames,
  replayTurnIndices,
  replayBreakLabel,
  type ReplayFrame,
  type ReplayWallTile,
} from '../replay-model';
import { Tile, tileName } from '../tiles';
import { MeldTiles } from '../components/MeldTiles';

function Hand({ player, label, mine }: { player: Player; label: string; mine?: boolean }) {
  return (
    <div className={`replay-game-hand ${mine ? 'replay-my-hand' : ''}`}>
      <div className="replay-player-caption">
        <b>{player.name}</b>
        <span>
          {label} · {player.score.toLocaleString()} 点
          {player.declared ? ` · ${player.declared === 'riichi' ? '立直' : '听牌'}` : ''}
        </span>
      </div>
      <div className="replay-hand-tiles">
        {player.hand.map((tile, i) => (
          <Tile
            key={i}
            code={tile}
            small
            drawn={i === player.drawnIndex}
            className={i === player.drawnIndex ? 'replay-tile-current' : ''}
          />
        ))}
        <div className="replay-game-melds">
          {player.melds.map((meld, i) => (
            <MeldTiles key={i} meld={meld} source={meld.type === 'ankan' ? null : 'opposite'} tiny revealConcealed />
          ))}
        </div>
      </div>
    </div>
  );
}

function WallTile({
  item,
  current,
  label,
  own,
  active,
}: {
  item: ReplayWallTile;
  current?: number;
  label?: string;
  own?: boolean;
  active?: boolean;
}) {
  return (
    <div
      className={`replay-wall-tile ${item.used || item.transferred ? 'wall-used' : ''} ${own ? 'wall-own-deal' : ''} ${current === item.id ? 'wall-current' : ''}`}
      data-tile-id={item.id}
      title={`${tileName(item.tile)}${item.used ? ' · 已摸取' : item.transferred ? ' · 补入王牌' : ' · 尚未摸取'}`}
    >
      <Tile code={item.tile} small />
      {label ? (
        <small className={active ? 'wall-label-active' : ''}>{label}</small>
      ) : item.transferred ? (
        <small>补王牌</small>
      ) : null}
    </div>
  );
}

function WallPanel({
  frame,
  round,
  me,
  onClose,
}: {
  frame: ReplayFrame;
  round: ReplayRound;
  me: Seat;
  onClose: () => void;
}) {
  const indicators = frame.position.dora.length;
  return (
    <section className="replay-wall-panel" aria-label="联动牌山">
      <header>
        <div>
          <b>牌山</b>
          <span>{replayBreakLabel(round)}</span>
        </div>
        <button onClick={onClose}>收起牌山</button>
      </header>
      <h3>
        起手发牌 <small>金色为{round.initial.players[me].name}起手牌</small>
      </h3>
      <div className="replay-wall-grid">
        {frame.dealt.map((item, i) => (
          <WallTile
            key={item.id}
            item={{ ...item, used: false }}
            current={frame.lastDrawId}
            own={round.dealOrder[i]?.seat === me}
          />
        ))}
      </div>
      <h3>
        活牌山{' '}
        <small>
          已摸 {frame.liveWall.filter((item) => item.used).length} 张 · 待摸{' '}
          {frame.position.wall.length} 张
        </small>
      </h3>
      <div className="replay-wall-legend">
        <span>亮：未摸</span>
        <span>暗：已摸</span>
        <span>蓝框：当前摸牌</span>
      </div>
      <div className="replay-wall-grid">
        {frame.liveWall.map((item) => (
          <WallTile key={item.id} item={item} current={frame.lastDrawId} />
        ))}
      </div>
      <h3>
        王牌 <small>原始牌位 · 宝指 / 里指标签点亮表示已开启</small>
      </h3>
      <div className="replay-wall-grid replay-dead-wall">
        {frame.deadWall.map((item, i) => (
          <div key={item.id} className="replay-dead-slot">
            <WallTile
              item={item}
              current={frame.lastDrawId}
              label={
                i < 4
                  ? `岭上 ${i + 1}`
                  : `${i % 2 === 0 ? '宝指' : '里指'} ${Math.floor((i - 4) / 2) + 1}`
              }
              active={i >= 4 && Math.floor((i - 4) / 2) < indicators}
            />
            {i < 4 && item.used && (
              <div className="wall-replacement">
                <Tile code={frame.position.deadWall[i]} small />
                <small>当前补入</small>
              </div>
            )}
          </div>
        ))}
      </div>
      {frame.liveWall.some((item) => item.transferred) && (
        <p className="replay-muted">
          暗色岭上牌已摸走，下方为此位置当前补入的牌。活牌山末端的“补王牌”已移入这里，不再从活牌山摸取。
        </p>
      )}
    </section>
  );
}

export function ReplayTable({
  round,
  names,
  viewerName,
  canPrevRound,
  canNextRound,
  onPrevRound,
  onNextRound,
}: {
  round: ReplayRound;
  names: [string, string];
  viewerName?: string;
  canPrevRound: boolean;
  canNextRound: boolean;
  onPrevRound: () => void;
  onNextRound: () => void;
}) {
  const frames = useMemo(() => buildReplayFrames(round), [round]);
  const turns = useMemo(() => replayTurnIndices(frames), [frames]);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [wallOpen, setWallOpen] = useState(false);
  const [me, setMe] = useState<Seat>(viewerName === names[1] ? 1 : 0);
  const frame = frames[Math.min(step, frames.length - 1)]!;
  const opponent = (1 - me) as Seat;
  useEffect(() => {
    if (!playing) return;
    if (step >= frames.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => setStep(step + 1), 800);
    return () => clearTimeout(timer);
  }, [playing, step, frames.length]);
  const go = (next: number) => {
    setPlaying(false);
    setStep(Math.max(0, Math.min(frames.length - 1, next)));
  };
  const prevTurn = [...turns].reverse().find((index) => frames[index]!.turn < frame.turn) ?? 0;
  const nextTurn = turns.find((index) => frames[index]!.turn > frame.turn) ?? frames.length - 1;
  return (
    <div className="replay-viewer">
      <div className="replay-view-heading">
        <b>
          第 {round.round} 局 · {round.honba} 本场
        </b>
        <span className="replay-turn-label" aria-live="polite">
          第 {frame.turn} 巡 · {frame.event?.message ?? '掷骰开局 · 起手发牌'}
        </span>
        <div className="replay-perspective" aria-label="回放视角">
          {names.map((name, i) => (
            <button key={i} aria-pressed={me === i} onClick={() => setMe(i as Seat)}>
              {name}视角
            </button>
          ))}
        </div>
      </div>
      {!frame.precise && (
        <p className="replay-note">
          {frame.warnings.join('；') || '此旧牌谱的部分中间状态未完整录制。'}
        </p>
      )}
      <div className="replay-table">
        <Hand player={frame.position.players[opponent]} label="对家 · 明牌" />
        <div className="replay-table-middle">
          {wallOpen ? (
            <WallPanel frame={frame} round={round} me={me} onClose={() => setWallOpen(false)} />
          ) : (
            <>
              <div className="replay-table-state">
                <span>第 {frame.turn} 巡</span>
                <b>{frame.event?.message ?? '掷骰开局 · 起手发牌'}</b>
                <span>余 {frame.position.wall.length} 张</span>
              </div>
              <div className="replay-rivers">
                {[opponent, me].map((seat) => (
                  <section key={seat} aria-label={`${names[seat]}牌河`}>
                    <small>{names[seat]}的牌河</small>
                    <div>
                      {frame.position.players[seat].river.map((discard, i) => (
                        <Tile
                          key={i}
                          code={discard.tile}
                          small
                          rotated={discard.riichi}
                          className={discard.called ? 'replay-called' : ''}
                        />
                      ))}
                    </div>
                  </section>
                ))}
              </div>
              {!!frame.position.guesses.length && (
                <div className="replay-guesses">
                  <span>已猜听口</span>
                  {frame.position.guesses.map((guess, i) => (
                    <Tile
                      key={i}
                      code={guess.tile}
                      tiny
                      className={guess.hit ? 'replay-tile-current' : ''}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
        <div className="replay-playback-controls">
          <div className="replay-main-controls">
            <button aria-pressed={wallOpen} onClick={() => setWallOpen(!wallOpen)}>
              {wallOpen ? '收起牌山' : '打开牌山'}
            </button>
            <button disabled={!canPrevRound} onClick={onPrevRound}>
              上一局
            </button>
            <button disabled={step === 0} onClick={() => go(prevTurn)}>
              上一巡
            </button>
            <button
              className="replay-play"
              onClick={() => setPlaying(!playing)}
              disabled={step === frames.length - 1 && !playing}
            >
              {playing ? '暂停' : '播放'}
            </button>
            <button disabled={step === frames.length - 1} onClick={() => go(nextTurn)}>
              下一巡
            </button>
            <button disabled={!canNextRound} onClick={onNextRound}>
              下一局
            </button>
          </div>
          <div className="replay-progress">
            <button disabled={step === 0} onClick={() => go(step - 1)}>
              上一步
            </button>
            <input
              type="range"
              min={0}
              max={frames.length - 1}
              value={step}
              aria-label="回放进度"
              onChange={(event) => go(Number(event.target.value))}
            />
            <span>
              {step} / {frames.length - 1}
            </span>
            <button disabled={step === frames.length - 1} onClick={() => go(step + 1)}>
              下一步
            </button>
          </div>
        </div>
        <Hand player={frame.position.players[me]} label="你的手牌" mine />
      </div>
    </div>
  );
}
