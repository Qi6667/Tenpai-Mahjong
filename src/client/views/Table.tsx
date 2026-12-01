import { useCallback, useEffect, useRef, useState } from 'react';
import type { CallOption, GameView, PlayerView, Seat } from '../../game/types';
import type { RoomAction, RoomInfo } from '../contracts';
import { Tile, TILE_TYPES, tileName } from '../tiles';
import { playTileSound } from '../audio';
import { OpponentHand } from '../components/OpponentHand';
import { previewDiscard } from '../table-motion';
import { CenterTray, HundredPointStick } from '../components/CenterTray';
import { TableAutomation, TurnClock } from '../components/TableAutomation';
import { MeldTiles } from '../components/MeldTiles';
import './table-tray.css';

const PHASE_NAMES: Record<GameView['phase'], string> = {
  race: '抢听',
  response: '鸣牌',
  guess: '猜牌',
  attack: '进攻',
  roundEnd: '本局结束',
  matchEnd: '比赛结束',
};
const CALL_NAMES: Record<CallOption['type'], string> = {
  chi: '吃',
  pon: '碰',
  kan: '明杠',
  ankan: '暗杠',
  kakan: '加杠',
};
type CallGroup = 'chi' | 'pon' | 'kan';
interface ActionOption {
  option: CallOption;
  action: 'call' | 'kan';
}

function formatTime(deadline: number, now: number, maxSeconds: number) {
  const seconds = Math.min(maxSeconds, Math.max(0, Math.ceil((deadline - now) / 1000)));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function PlayerBadge({
  player,
  active,
  mine,
  role,
}: {
  player: PlayerView;
  active: boolean;
  mine?: boolean;
  role?: string;
}) {
  return (
    <div className={`player-badge ${active ? 'player-active' : ''}`}>
      <span className="player-wind">{player.wind}</span>
      <b className="player-name">
        {player.name}
        {mine && <small>（你）</small>}
      </b>
      <span className="player-role">
        {[role, player.declared === 'riichi' ? '立直' : player.declared ? '听牌' : '']
          .filter(Boolean)
          .join(' · ')}
      </span>
      <strong className="player-score">
        {player.score.toLocaleString()}
        <small>点</small>
      </strong>
    </div>
  );
}

function Melds({ player }: { player: PlayerView }) {
  return (
    <div className="melds">
      {player.melds.map((meld, i) => (
        <MeldTiles key={i} meld={meld} source={meld.type === 'ankan' ? null : 'opposite'} className="meld" />
      ))}
    </div>
  );
}

function River({
  player,
  opponent,
  revealed,
}: {
  player: PlayerView;
  opponent?: boolean;
  revealed: boolean;
}) {
  return (
    <div
      className={`river ${opponent ? 'opponent-river' : 'my-river'}`}
      role="group"
      aria-label={opponent ? '对手牌河' : '你的牌河'}
      data-river-rotation={opponent ? 180 : 0}
    >
      <div className="river-grid">
        {player.river.map((discard, i) => {
          const hidden = !revealed && (discard.hidden || discard.tile === 'back');
          return (
            <div
              key={i}
              data-discard-index={i}
              className={`discard ${discard.called ? 'discard-called' : ''}`}
              title={
                hidden
                  ? '扣牌 · 放过自摸'
                  : `${tileName(discard.tile)}${discard.riichi ? ' · 立直' : ''}${discard.called ? ' · 已鸣牌' : ''}`
              }
            >
              <Tile code={discard.tile} small back={hidden} rotated={discard.riichi} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Table({
  view,
  room,
  onAction,
  pending,
  now,
  sound,
  onReturn,
}: {
  view: GameView;
  room: RoomInfo;
  onAction: (action: RoomAction) => Promise<void>;
  pending: boolean;
  now: number;
  sound: boolean;
  onReturn: () => void;
}) {
  const me = view.players[view.me];
  const otherSeat = (1 - view.me) as Seat;
  const opponent = view.players[otherSeat];
  const myTurn = view.turn === view.me;
  const [declaration, setDeclaration] = useState<'riichi' | 'tenpai' | null>(null);
  const [selectedTile, setSelectedTile] = useState<number | null>(null);
  const [discardPreview, setDiscardPreview] = useState<{
    eventId: number;
    round: number;
    player: PlayerView;
  } | null>(null);
  const [guess, setGuess] = useState<string | null>(null);
  const [callGroup, setCallGroup] = useState<CallGroup | null>(null);
  const [noCalls, setNoCalls] = useState(false);
  const [fast, setFast] = useState(false);
  const [auto, setAuto] = useState(true);
  const inFlight = useRef(false);
  const isEnd = view.phase === 'roundEnd' || view.phase === 'matchEnd';
  const attackMine = view.phase === 'attack' && view.attacker === view.me;
  const showGuessPalette =
    view.attacker !== null && view.attacker !== view.me && view.phase === 'guess';
  const role = (seat: Seat) =>
    view.attacker === null ? undefined : view.attacker === seat ? '进攻' : '防守';

  // Polling an unchanged snapshot must not clear the user's first tap.
  useEffect(() => {
    setDeclaration(null);
    setSelectedTile(null);
    setGuess(null);
    setCallGroup(null);
  }, [view.eventId, view.phase, view.round]);

  const submit = useCallback(
    async (action: RoomAction) => {
      if (pending || inFlight.current) return;
      inFlight.current = true;
      if (action.type === 'discard' && view.actions.discardIndices.includes(action.index)) {
        setDiscardPreview({
          eventId: view.eventId,
          round: view.round,
          player: previewDiscard(
            me,
            action.index,
            action.declare,
            view.phase === 'attack' && view.actions.canTsumo,
          ),
        });
        playTileSound(sound);
      }
      setSelectedTile(null);
      setGuess(null);
      setCallGroup(null);
      try {
        await onAction(action);
      } finally {
        setDiscardPreview(null);
        inFlight.current = false;
      }
    },
    [onAction, pending, view, me, sound],
  );

  useEffect(() => {
    if (!attackMine || pending || !auto) return;
    // Each response reveals only one new tile; advance discards the previous
    // non-winning tile and draws the next in one network trip.
    const action: RoomAction | null = view.actions.canDraw
      ? { type: 'draw' }
      : view.actions.canTsumo || (!noCalls && view.actions.kans.length) || me.drawnIndex === null
        ? null
        : { type: 'advance' };
    if (!action) return;
    const delay = action.type === 'draw' ? (fast ? 100 : 120) : fast ? 180 : 300;
    const timer = window.setTimeout(() => void submit(action), delay);
    return () => window.clearTimeout(timer);
  }, [
    attackMine,
    pending,
    auto,
    fast,
    view.eventId,
    view.actions.canDraw,
    view.actions.canTsumo,
    view.actions.kans.length,
    noCalls,
    me.drawnIndex,
    submit,
  ]);

  const eligible =
    declaration === 'riichi'
      ? view.actions.riichiIndices
      : declaration === 'tenpai'
        ? view.actions.tenpaiIndices
        : view.actions.discardIndices;
  const selectDiscard = (index: number) => {
    if (!eligible.includes(index) || pending || inFlight.current) return;
    setSelectedTile(selectedTile === index ? null : index);
  };
  const discardTile = (index: number) => {
    if (!eligible.includes(index) || pending || inFlight.current) return;
    void submit({ type: 'discard', index, ...(declaration ? { declare: declaration } : {}) });
  };
  const selectGuess = (tile: string) => {
    if (pending || !view.actions.canGuess || inFlight.current || guessedTiles.has(tile)) return;
    if (guess !== tile) {
      setGuess(tile);
      return;
    }
    void submit({ type: 'guess', tile });
  };
  const confirmGuess = () => {
    if (guess === null || guessedTiles.has(guess) || !view.actions.canGuess) return;
    void submit({ type: 'guess', tile: guess });
  };
  const guessedTiles = new Set(view.guesses.map((item) => item.tile));
  const groups: Record<CallGroup, ActionOption[]> = { chi: [], pon: [], kan: [] };
  for (const option of view.actions.calls)
    groups[option.type === 'chi' ? 'chi' : option.type === 'pon' ? 'pon' : 'kan'].push({
      option,
      action: 'call',
    });
  for (const option of view.actions.kans) groups.kan.push({ option, action: 'kan' });
  const chooseGroup = (group: CallGroup) => {
    if (noCalls) return;
    const options = groups[group];
    setSelectedTile(null);
    setDeclaration(null);
    if (options.length === 1)
      void submit({ type: options[0]!.action, option: options[0]!.option.id });
    else setCallGroup(callGroup === group ? null : group);
  };
  const toggleDeclaration = (kind: 'riichi' | 'tenpai') => {
    setDeclaration(declaration === kind ? null : kind);
    setSelectedTile(null);
    setCallGroup(null);
  };

  let instruction = '等待对手';
  if (view.phase === 'race' && myTurn)
    instruction =
      selectedTile === null ? '单击选牌，双击打出' : '单击取消，双击打出，也可点「打出」';
  if (view.phase === 'response')
    instruction = view.actions.canPass ? '选择吃、碰、杠，或过' : '等待对手鸣牌';
  if (showGuessPalette)
    instruction = view.actions.canGuess
      ? `第 ${view.guessesThisBatch + 1} 猜 · ${guess ? '再点浮起的牌或「选择」确认' : '点牌选中，再确认选择'}`
      : '对手逐张摸切中';
  if (view.phase === 'guess' && !showGuessPalette) instruction = '等待对手猜牌';
  if (view.phase === 'attack' && !attackMine) instruction = '对手逐张摸切中，观察对手手牌与牌河';
  if (attackMine)
    instruction = view.actions.canTsumo
      ? '可以自摸，或扣牌放过'
      : view.actions.kans.length
        ? '可以暗杠；也可双击摸入牌或选中后点「打出」'
        : `逐张进攻 · 剩余 ${view.attackDrawsLeft} 张`;
  if (declaration)
    instruction = `${declaration === 'riichi' ? '立直' : '听牌'} · 双击亮牌，或选中后点「打出」`;
  if (isEnd) instruction = '本局结束';
  const visibleMe =
    discardPreview && discardPreview.eventId === view.eventId && discardPreview.round === view.round
      ? discardPreview.player
      : me;

  return (
    <main className={`game-main ${showGuessPalette ? 'defending-table' : ''}`}>
      <section className="mahjong-table tray-table" aria-label="双人麻将牌桌">
        <aside className="table-left-rail" aria-label="指示牌与快捷设置">
          <div className="table-dora-panel" role="group" aria-label="王牌区与本场棒">
            <span className="dora-label">宝牌指示牌</span>
            <div className="dora-tiles">
              {Array.from({ length: 5 }, (_, i) => {
                const indicators = view.doraIndicators ?? view.dora;
                return <Tile key={i} code={indicators[i]} back={i >= indicators.length} tiny />;
              })}
            </div>
            <div
              className="table-honba-counter"
              title="百点本场棒"
              aria-label={`${view.honba ?? 0} 本场`}
            >
              <HundredPointStick />
              <span>× {view.honba ?? 0}</span>
            </div>
          </div>
          <div className="table-left-controls">
            <TableAutomation
              view={view}
              pending={pending}
              onAction={submit}
              onNoCallsChange={setNoCalls}
            />
          </div>
        </aside>
        <div className="table-statusbar">
          <span>{PHASE_NAMES[view.phase]}</span>
          <span className="table-target">
            目标 {view.targetScore?.toLocaleString() ?? '30,000'} 点
          </span>
          <time
            className={view.deadline <= now ? 'time-expired' : ''}
            title={
              view.deadline <= now
                ? '限时已到，本局继续打完'
                : `总限时 ${room.durationMinutes} 分钟`
            }
          >
            {formatTime(view.deadline, now, room.durationMinutes * 60)}
          </time>
        </div>
        <div className="opponent-area">
          <PlayerBadge player={opponent} active={view.turn === otherSeat} role={role(otherSeat)} />
          <div className="opponent-hand">
            <OpponentHand player={opponent} round={view.round} revealed={isEnd} sound={sound} />
            <Melds player={opponent} />
          </div>
        </div>
        <div className="rivers-area table-center-field">
          <River player={opponent} opponent revealed={isEnd} />
          <CenterTray view={view} />
          <River player={visibleMe} revealed={isEnd} />
        </div>
        <div className="me-area">
          <PlayerBadge player={me} active={myTurn} mine role={role(view.me)} />
          <Melds player={me} />
        </div>
      </section>

      <aside className="guess-history" aria-label="双方同步的猜牌记录">
        <b>已猜 {view.guesses.length}</b>
        <div className="guess-history-tiles">
          {view.guesses.map((item, i) => (
            <div
              key={i}
              className={item.hit ? 'guess-hit' : ''}
              title={`第 ${item.batch} 轮 · ${item.hit ? '命中' : '未中'}`}
            >
              <Tile code={item.tile} small />
              <small>{item.hit ? '中' : item.batch}</small>
            </div>
          ))}
        </div>
        {!view.guesses.length && <span className="empty-note">尚未猜牌</span>}
        <span className="river-key">横牌：立直</span>
      </aside>

      <section className="hand-panel">
        <div className="hand-instruction" aria-live="polite">
          <span>{instruction}</span>
          <small>{showGuessPalette ? `第 ${view.guessBatch} 轮` : `${me.draws} / 18 巡`}</small>
          {attackMine && (
            <div className="auto-controls">
              <label>
                <input
                  type="checkbox"
                  checked={auto}
                  onChange={(event) => setAuto(event.target.checked)}
                />
                自动摸切
              </label>
              <button
                type="button"
                className={fast ? 'speed-active' : ''}
                onClick={() => setFast(!fast)}
              >
                {fast ? '快速' : '常速'}
              </button>
            </div>
          )}
        </div>
        {showGuessPalette ? (
          <>
            <section className="defender-reference" aria-label="你的手牌，猜牌参考">
              <div className="defender-reference-label">
                <b>你的手牌</b>
                <span>猜牌参考</span>
              </div>
              <div className="defender-reference-tiles">
                {(me.hand ?? []).map((tile, i) => (
                  <Tile key={`${i}-${tile}`} code={tile} drawn={i === me.drawnIndex} small />
                ))}
                <Melds player={me} />
              </div>
            </section>
            <div className="guess-confirm-bar" aria-label="确认猜牌">
              {guess !== null ? (
                <>
                  <span className="guess-selection-name">{tileName(guess)}</span>
                  <button
                    type="button"
                    className="action-button action-discard"
                    disabled={pending || !view.actions.canGuess}
                    onClick={confirmGuess}
                  >
                    选择
                  </button>
                  <button
                    type="button"
                    className="action-button action-cancel"
                    disabled={pending}
                    onClick={() => setGuess(null)}
                  >
                    取消
                  </button>
                </>
              ) : (
                <span className="guess-selection-hint">
                  {view.actions.canGuess ? '选中下方牌，确认你猜的听口' : '等待下一次猜牌'}
                </span>
              )}
            </div>
            <div className="guess-palette" aria-label="全部三十四种牌，选中后再次点击或点选择确认">
              {TILE_TYPES.map((tile) => (
                <div
                  key={tile}
                  className="guess-tile-slot"
                  onClick={(event) => {
                    if (event.target === event.currentTarget) selectGuess(tile);
                  }}
                >
                  <Tile
                    code={tile}
                    selected={guess === tile}
                    disabled={pending || !view.actions.canGuess || guessedTiles.has(tile)}
                    className={guessedTiles.has(tile) ? 'tile-guessed' : ''}
                    label={`${tileName(tile)}${guessedTiles.has(tile) ? '，已猜过' : guess === tile ? '，已选中，再次点击或点选择确认' : '，点击选中'}`}
                    onClick={() => selectGuess(tile)}
                  />
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="action-bar">
              <TurnClock view={view} now={now} />
              {eligible.length > 0 && (
                <button
                  type="button"
                  className="action-button action-discard"
                  disabled={pending || selectedTile === null || !eligible.includes(selectedTile)}
                  onClick={() => selectedTile !== null && discardTile(selectedTile)}
                >
                  打出
                </button>
              )}
              {(view.actions.riichiIndices.length > 0 || view.actions.tenpaiIndices.length > 0) && (
                <button
                  className={`action-button ${declaration ? 'action-selected' : ''}`}
                  disabled={pending}
                  onClick={() =>
                    toggleDeclaration(view.actions.riichiIndices.length > 0 ? 'riichi' : 'tenpai')
                  }
                >
                  {view.actions.riichiIndices.length > 0 ? '立直' : '听牌'}
                </button>
              )}
              {!noCalls &&
                (['chi', 'pon', 'kan'] as CallGroup[])
                  .filter((group) => groups[group].length > 0)
                  .map((group) => (
                    <button
                      key={group}
                      className={`action-button ${callGroup === group ? 'action-selected' : ''}`}
                      disabled={pending}
                      onClick={() => chooseGroup(group)}
                    >
                      {{ chi: '吃', pon: '碰', kan: '杠' }[group]}
                    </button>
                  ))}
              {view.actions.canPass && (
                <button
                  className="action-button"
                  disabled={pending}
                  onClick={() => void submit({ type: 'pass' })}
                >
                  过
                </button>
              )}
              {view.actions.canTsumo && (
                <button
                  className="action-button action-tsumo"
                  disabled={pending}
                  onClick={() => void submit({ type: 'tsumo' })}
                >
                  自摸
                </button>
              )}
              {view.actions.canTsumo && attackMine && me.drawnIndex !== null && (
                <button
                  className="action-button"
                  disabled={pending}
                  onClick={() => void submit({ type: 'discard', index: me.drawnIndex! })}
                >
                  扣牌放过
                </button>
              )}
              {attackMine && view.actions.canDraw && !auto && (
                <button
                  className="action-button"
                  disabled={pending}
                  onClick={() => void submit({ type: 'draw' })}
                >
                  摸牌
                </button>
              )}
              {(declaration || selectedTile !== null || callGroup) && (
                <button
                  className="action-button action-cancel"
                  disabled={pending}
                  onClick={() => {
                    setDeclaration(null);
                    setSelectedTile(null);
                    setCallGroup(null);
                  }}
                >
                  取消
                </button>
              )}
              {!noCalls && callGroup && groups[callGroup].length > 1 && (
                <div className="call-options" role="group" aria-label="选择鸣牌组合">
                  <b>选择组合</b>
                  {groups[callGroup].map(({ option, action }) => (
                    <button
                      key={option.id}
                      className="call-choice"
                      disabled={pending}
                      aria-label={`${CALL_NAMES[option.type]} ${option.tiles.map(tileName).join('、')}`}
                      onClick={() => void submit({ type: action, option: option.id })}
                    >
                      <span>{CALL_NAMES[option.type]}</span>
                      <span className="call-choice-tiles">
                        {option.tiles.map((tile, i) => (
                          <Tile key={i} code={tile} small />
                        ))}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="my-hand" aria-label="你的手牌，单击选中或取消，双击打出">
              {(visibleMe.hand ?? []).map((tile, i) => (
                <div
                  key={`${i}-${tile}`}
                  className="hand-tile-slot"
                  onClick={(event) => {
                    if (event.target === event.currentTarget) selectDiscard(i);
                  }}
                  onDoubleClick={() => discardTile(i)}
                >
                  <Tile
                    code={tile}
                    drawn={i === visibleMe.drawnIndex}
                    selected={selectedTile === i}
                    disabled={pending || !eligible.includes(i)}
                    onClick={() => selectDiscard(i)}
                    label={`${tileName(tile)}，${selectedTile === i ? '已选中，单击取消，双击打出' : '单击选中，双击打出'}`}
                    className={`${!eligible.includes(i) && eligible.length ? 'tile-ineligible' : ''} ${declaration && eligible.includes(i) ? 'tile-eligible' : ''}`}
                  />
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {isEnd && view.result && (
        <div className="modal-backdrop result-backdrop">
          <section
            className="result-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="result-title"
          >
            <h2 id="result-title">
              {view.phase === 'matchEnd'
                ? me.score === opponent.score
                  ? '比赛结束 · 平局'
                  : me.score > opponent.score
                    ? '比赛结束 · 你获胜'
                    : '比赛结束 · 对手获胜'
                : view.result.reason === 'tsumo'
                  ? `${view.players[view.result.winner!].name} 自摸`
                  : '本局流局'}
            </h2>
            <p>{view.result.message}</p>
            {view.result.score && (
              <div className="score-result">
                <strong>+{view.result.score.points.toLocaleString()} 点</strong>
                <span>
                  {view.result.score.title} · {view.result.score.han} 番 {view.result.score.fu} 符
                </span>
                <div className="yaku-list">
                  {view.result.score.yaku.map((item, i) => (
                    <span key={i}>
                      {item.name} {item.han}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {!!view.result.waits.length && (
              <div className="result-waits">
                <span>听口</span>
                {view.result.waits.map((tile, i) => (
                  <Tile key={i} code={tile} small />
                ))}
              </div>
            )}
            <div className="result-scores">
              {view.players.map((player, i) => (
                <div key={i}>
                  <span>{player.name}</span>
                  <b>{player.score.toLocaleString()} 点</b>
                </div>
              ))}
            </div>
            {view.attacker !== null && view.players[view.attacker].hand && (
              <div className="result-hand">
                <span>进攻方亮牌</span>
                <div>
                  {view.players[view.attacker].hand!.map((tile, i) => (
                    <Tile
                      key={i}
                      code={tile}
                      tiny
                      drawn={i === view.players[view.attacker!].drawnIndex}
                    />
                  ))}
                </div>
                <Melds player={view.players[view.attacker]} />
              </div>
            )}
            {view.actions.canNext && view.phase !== 'matchEnd' && (
              <button
                className="button button-primary"
                disabled={pending}
                onClick={() => void submit({ type: 'next' })}
              >
                掷骰 · 开始下一局
              </button>
            )}
            {view.phase === 'roundEnd' && (
              <p className="next-dealer-note">
                {view.actions.canNext
                  ? '你是下一局庄家，由你掷骰开局。'
                  : `等待下一局庄家 ${view.players[view.nextDealer].name} 掷骰开局。`}
              </p>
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
                  onClick={() => void submit({ type: 'rematch' })}
                >
                  重新开局
                </button>
              </>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
