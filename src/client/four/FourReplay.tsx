import { useEffect, useMemo, useState } from 'react';
import type {
  FourMode,
  FourReplayEvent,
  FourReplayPosition,
  FourSeat,
} from '../../game/four/types';
import type { FourReplayMatch } from '../four-contracts';
import { api } from '../api';
import { Tile, tileName } from '../tiles';
import { FourBoard, FourMelds } from './FourTable';
import { FOUR_MODE_NAMES } from './FourWaitingRoom';
import { ReplayEmpty, ReplayLibrary } from '../views/ReplayLibrary';
import './four.css';

const EVENT_NAMES: Record<string, string> = {
  qipai: '配牌',
  zimo: '摸牌',
  dapai: '打牌',
  fulou: '副露',
  gang: '开杠',
  gangzimo: '岭上摸牌',
  kaigang: '新宝牌指示牌',
  hule: '和牌',
  pingju: '流局',
  roundEnd: '本局结束',
};
function reason(match: FourReplayMatch) {
  return match.reason === 'forfeit'
    ? '离席判负'
    : match.reason === 'bankrupt'
      ? '击飞结束'
      : match.reason === 'challenge'
        ? '五关完成'
        : match.config.roundLength === 'east'
          ? '东风场结束'
          : '半庄结束';
}
function eventTile(event: FourReplayEvent) {
  const value = event.data.p;
  return typeof value === 'string' && /^[mpsz][0-9]/.test(value) ? value.slice(0, 2) : null;
}
function Wall({
  match,
  roundIndex,
  position,
  perspective,
}: {
  match: FourReplayMatch;
  roundIndex: number;
  position: FourReplayPosition;
  perspective: FourSeat;
}) {
  const round = match.rounds[roundIndex]!;
  const remaining = new Set(position.wallSlots);
  const deal = new Map(round.dealOrder.map((item) => [item.slot, item.seat]));
  const dora = round.doraSlots ?? round.wallOrder.slice(-10, -5);
  const ura = round.uraSlots ?? round.wallOrder.slice(-5);
  const originalDead = round.deadWallSlots ?? round.wallOrder.slice(-14);
  const dead = position.wallSlots.length >= 14 ? position.wallSlots.slice(0, 14) : originalDead;
  const live = round.wallOrder.filter(
    (slot) => !originalDead.includes(slot) && !dead.includes(slot),
  );
  const spentRinshan = originalDead.filter((slot) => !dead.includes(slot));
  const tile = (slot: number, label?: string) => (
    <span
      key={slot}
      className={`four-wall-tile ${remaining.has(slot) ? '' : 'four-wall-consumed'} ${deal.get(slot) === perspective ? 'four-wall-my-deal' : ''}`}
      title={`原始牌位 ${slot + 1} · ${tileName(round.rawWall[slot]!)}${remaining.has(slot) ? ' · 尚未摸取' : ' · 已摸取'}`}
    >
      <Tile code={round.rawWall[slot]} tiny />
      <small>{label ?? slot + 1}</small>
    </span>
  );
  return (
    <section className="four-replay-wall" aria-label="本巡牌山">
      <h3>
        庄家掷骰 {round.dice[0]} + {round.dice[1]} · 配牌起点 {round.wallOrder[0]! + 1}
      </h3>
      <p>亮牌尚未摸取，暗牌已经摸取；金色框标出{match.names[perspective]}的起手牌。</p>
      <h4>起手配牌 · 按实际摸取顺序</h4>
      <div className="four-deal-rows">
        {match.seatOrder.map((seat) => (
          <div key={seat}>
            <b>{match.names[seat]}</b>
            <div>
              {round.dealOrder.filter((item) => item.seat === seat).map((item) => tile(item.slot))}
            </div>
          </div>
        ))}
      </div>
      <h4>完整活牌山 · 已摸牌保留原位</h4>
      <div className="four-wall-blocks">
        {Array.from({ length: Math.ceil(live.length / 6) }, (_, i) => (
          <div key={i}>{live.slice(i * 6, i * 6 + 6).map((slot) => tile(slot))}</div>
        ))}
      </div>
      <h4>王牌 · 岭上牌与宝牌指示牌</h4>
      <div className="four-dead-wall">
        {dead.map((slot, i) =>
          tile(
            slot,
            dora.includes(slot)
              ? `宝指${dora.indexOf(slot) + 1}${dora.indexOf(slot) < position.doraIndicators.length ? ' · 已开' : ''}`
              : ura.includes(slot)
                ? `里指${ura.indexOf(slot) + 1}`
                : originalDead.includes(slot)
                  ? `岭上${originalDead.indexOf(slot) + 1}`
                  : '补入王牌',
          ),
        )}
      </div>
      {spentRinshan.length > 0 && (
        <>
          <h4>已用岭上牌 · 保留原始牌位</h4>
          <div className="four-dead-wall">{spentRinshan.map((slot) => tile(slot, '已摸取'))}</div>
        </>
      )}
    </section>
  );
}
export function FourReplay({ mode }: { mode: FourMode }) {
  const [matches, setMatches] = useState<FourReplayMatch[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [matchId, setMatchId] = useState<string | null>(null);
  const [roundIndex, setRoundIndex] = useState(0);
  const [step, setStep] = useState(0);
  const [perspective, setPerspective] = useState<FourSeat>(0);
  const [wall, setWall] = useState(false);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setLoaded(false);
    setError('');
    void api<{ matches: FourReplayMatch[] }>(
      `modes/${mode}/replays`,
      null,
      undefined,
      controller.signal,
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        setMatches(data.matches);
        setMatchId(null);
        setError('');
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setError(cause instanceof Error ? cause.message : '读取牌谱失败。');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoaded(true);
      });
    return () => controller.abort();
  }, [mode, attempt]);
  const match = matches.find((item) => item.id === matchId) ?? null;
  const round = match?.rounds[roundIndex];
  const events = useMemo(() => round?.events.filter((event) => !!event.position) ?? [], [round]);
  const event = events[step];
  const position = event?.position;
  useEffect(() => {
    if (!playing || !events.length) return;
    const timer = window.setTimeout(() => {
      if (step >= events.length - 1) setPlaying(false);
      else setStep(step + 1);
    }, 950);
    return () => window.clearTimeout(timer);
  }, [playing, events.length, step]);
  const changeRound = (index: number) => {
    setRoundIndex(index);
    setStep(0);
    setPlaying(false);
  };
  const changeStep = (index: number) => {
    setStep(Math.max(0, Math.min(events.length - 1, index)));
    setPlaying(false);
  };
  const turnStep = (direction: -1 | 1) => {
    let index = step + direction;
    while (
      index > 0 &&
      index < events.length - 1 &&
      !['zimo', 'gangzimo', 'qipai'].includes(events[index]!.type)
    )
      index += direction;
    changeStep(index);
  };
  const currentPlayer = position?.players[perspective];
  return (
    <div className="replay-layout">
      <ReplayLibrary
        title={FOUR_MODE_NAMES[mode]}
        matches={matches}
        selectedId={matchId}
        loading={!loaded}
        error={error}
        onRetry={() => setAttempt((value) => value + 1)}
        onSelect={(id) => {
          const selected = matches.find((item) => item.id === id);
          if (!selected) return;
          setMatchId(id);
          setRoundIndex(0);
          setStep(0);
          setPerspective(selected.seatOrder[0]);
          setPlaying(false);
        }}
      />
      <section className="replay-match-content four-replay-content">
        {!match ? (
          <ReplayEmpty />
        ) : (
          <>
            <div className="replay-match-summary">
              <b>
                {match.winners.length
                  ? `${match.winners.map((seat) => match.names[seat]).join('、')} 获胜`
                  : '本场平局'}
              </b>
              <span>{reason(match)}</span>
              <span>
                {match.names
                  .map((name, seat) => `${name} ${match.scores[seat]!.toLocaleString()}`)
                  .join(' · ')}
              </span>
            </div>
            {match.incomplete && (
              <p className="replay-note">
                离席时尚未结束的第 {match.omittedRound} 局已省略，保留此前完整牌谱。
              </p>
            )}
            {!round ? (
              <p>本场没有已结束的局。</p>
            ) : (
              <>
                <div className="four-replay-controls">
                  <button disabled={roundIndex === 0} onClick={() => changeRound(roundIndex - 1)}>
                    上一局
                  </button>
                  <select
                    aria-label="选择局"
                    value={roundIndex}
                    onChange={(e) => changeRound(Number(e.target.value))}
                  >
                    {match.rounds.map((item, i) => (
                      <option key={i} value={i}>
                        第 {i + 1} 局 · {item.wind}
                        {item.handNumber}局 {item.honba}本场
                      </option>
                    ))}
                  </select>
                  <button
                    disabled={roundIndex >= match.rounds.length - 1}
                    onClick={() => changeRound(roundIndex + 1)}
                  >
                    下一局
                  </button>
                  <button disabled={step === 0} onClick={() => turnStep(-1)}>
                    上一巡
                  </button>
                  <button disabled={step === 0} onClick={() => changeStep(step - 1)}>
                    上一步
                  </button>
                  <button disabled={!events.length} onClick={() => setPlaying(!playing)}>
                    {playing ? '暂停' : '播放'}
                  </button>
                  <button disabled={step >= events.length - 1} onClick={() => changeStep(step + 1)}>
                    下一步
                  </button>
                  <button disabled={step >= events.length - 1} onClick={() => turnStep(1)}>
                    下一巡
                  </button>
                  <button aria-pressed={wall} onClick={() => setWall(!wall)}>
                    {wall ? '关闭牌山' : '打开牌山'}
                  </button>
                  <select
                    aria-label="观察视角"
                    value={perspective}
                    onChange={(e) => setPerspective(Number(e.target.value) as FourSeat)}
                  >
                    {match.seatOrder.map((seat) => (
                      <option key={seat} value={seat}>
                        {match.names[seat]}的视角
                      </option>
                    ))}
                  </select>
                  <label className="four-replay-progress">
                    {step + 1} / {events.length}
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, events.length - 1)}
                      value={step}
                      onChange={(e) => changeStep(Number(e.target.value))}
                    />
                  </label>
                </div>
                <div className="four-replay-event" aria-live="polite">
                  {event && (
                    <>
                      {event.seat === null ? '' : `${match.names[event.seat]} · `}
                      {EVENT_NAMES[event.type] ?? event.type}
                      {eventTile(event) && ` · ${tileName(eventTile(event)!)}`}
                    </>
                  )}
                </div>
                {position && (
                  <div className="four-replay-table-wrap">
                    <FourBoard
                      {...position}
                      round={round.round}
                      me={perspective}
                      dealer={round.dealer}
                      animated={false}
                      ownHand={
                        currentPlayer && (
                          <>
                            <div className="four-my-badge">
                              <b>{currentPlayer.name}</b>
                              <span>
                                {currentPlayer.wind} · {currentPlayer.score.toLocaleString()}
                              </span>
                            </div>
                            <div className="four-my-hand">
                              <div className="four-my-concealed">
                                {currentPlayer.hand?.map((tile, i) => (
                                  <Tile
                                    key={i}
                                    code={tile}
                                    drawn={i === currentPlayer.drawnIndex}
                                  />
                                ))}
                              </div>
                              <FourMelds player={currentPlayer} players={position.players} />
                            </div>
                          </>
                        )
                      }
                    />
                    {wall && (
                      <Wall
                        match={match}
                        roundIndex={roundIndex}
                        position={position}
                        perspective={perspective}
                      />
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </section>
    </div>
  );
}
