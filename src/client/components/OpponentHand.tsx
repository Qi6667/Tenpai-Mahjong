import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { PlayerView } from '../../game/types';
import { Tile } from '../tiles';
import { playTileSound } from '../audio';
import {
  newDiscardMotions,
  opponentHandAdvanced,
  postDiscardHand,
  OPPONENT_DISCARD_FLIGHT_MS,
  OPPONENT_HAND_HOLD_MS,
  type DiscardMotion,
  type PostDiscardHand,
} from '../table-motion';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
const PORTRAIT_TABLE = '(max-width: 1000px) and (orientation: portrait)';

export function OpponentHand({
  player,
  round,
  revealed,
  sound,
}: {
  player: PlayerView;
  round: number;
  revealed: boolean;
  sound: boolean;
}) {
  const previous = useRef({ player, round });
  const latest = useRef(player);
  latest.current = player;
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const timer = useRef<number | undefined>(undefined);
  const holdTimer = useRef<number | undefined>(undefined);
  const handRef = useRef<HTMLDivElement>(null);
  const queue = useRef<DiscardMotion[]>([]);
  const active = useRef<DiscardMotion | null>(null);
  const heldHand = useRef<PostDiscardHand | null>(null);
  const hiddenTargets = useRef(new Set<Element>());
  const [shown, setShown] = useState(player);
  const [motion, setMotion] = useState<DiscardMotion | null>(null);
  const [observation, setObservation] = useState<PostDiscardHand | null>(null);
  const [flightStyle, setFlightStyle] = useState<CSSProperties | null>(null);
  const [reducedMotion, setReducedMotion] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(REDUCED_MOTION).matches,
  );

  const showNext = useCallback(() => {
    window.clearTimeout(holdTimer.current);
    holdTimer.current = undefined;
    heldHand.current = null;
    setObservation(null);
    const next = queue.current.shift() ?? null;
    active.current = next;
    setMotion(next);
    setFlightStyle(null);
    if (!next) setShown(latest.current);
  }, []);

  const revealTargets = useCallback(() => {
    for (const target of hiddenTargets.current) target.classList.remove('discard-queued');
    hiddenTargets.current.clear();
  }, []);

  useLayoutEffect(() => {
    const preference = window.matchMedia(REDUCED_MOTION);
    const update = () => setReducedMotion(preference.matches);
    preference.addEventListener('change', update);
    return () => preference.removeEventListener('change', update);
  }, []);

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { player, round };
    if (round !== before.round || revealed || player.river.length < before.player.river.length) {
      if (revealed && round === before.round && player.river.length > before.player.river.length)
        playTileSound(soundRef.current);
      window.clearTimeout(timer.current);
      window.clearTimeout(holdTimer.current);
      timer.current = undefined;
      holdTimer.current = undefined;
      queue.current = [];
      active.current = null;
      heldHand.current = null;
      revealTargets();
      setShown(player);
      setMotion(null);
      setObservation(null);
      setFlightStyle(null);
      return;
    }
    queue.current.push(...newDiscardMotions(before.player, player));
    // River is rendered by Table. Hide all not-yet-landed tiles before paint,
    // including new arrivals appended while the current flight keeps running.
    const pending = active.current ? [active.current, ...queue.current] : queue.current;
    for (const item of reducedMotion ? [] : pending) {
      const target = document.querySelector(
        `.opponent-river [data-discard-index="${item.riverIndex}"]`,
      );
      if (target) {
        target.classList.add('discard-queued');
        hiddenTargets.current.add(target);
      }
    }
    // A later opponent action takes precedence over the observation pause.
    // Unchanged polls must neither shorten it nor restart the 900ms clock.
    if (!active.current && (!heldHand.current || opponentHandAdvanced(before.player, player)))
      showNext();
  }, [player, round, revealed, reducedMotion, revealTargets, showNext]);

  useLayoutEffect(() => {
    if (!motion) return;
    const source = handRef.current?.querySelector(`[data-hand-index="${motion.sourceIndex}"]`);
    const target = document.querySelector(
      `.opponent-river [data-discard-index="${motion.riverIndex}"]`,
    );
    if (!reducedMotion && source && target) {
      const from = source.getBoundingClientRect();
      const targetTile = target.querySelector('.tile') ?? target;
      const to = targetTile.getBoundingClientRect();
      const portrait = window.matchMedia(PORTRAIT_TABLE).matches;
      const width = portrait ? from.height : from.width;
      const height = portrait ? from.width : from.height;
      const startTurn = portrait ? 90 : 0;
      const riverTurn = Number(
        target.closest('[data-river-rotation]')?.getAttribute('data-river-rotation') ?? 0,
      );
      const endTurn =
        (startTurn + riverTurn + (targetTile.classList.contains('tile-rotated') ? 90 : 0)) % 360;
      const sideways = endTurn % 180 !== 0;
      // Portal coordinates are viewport coordinates. Rotate the actual tile,
      // rather than stretching its face to the rotated bounding rectangle.
      setFlightStyle({
        left: from.left,
        top: from.top,
        width,
        height,
        '--flight-start-x': `${portrait ? from.width : 0}px`,
        '--flight-start-turn': `${startTurn}deg`,
        '--flight-x': `${to.left - from.left + (endTurn === 90 || endTurn === 180 ? to.width : 0)}px`,
        '--flight-y': `${to.top - from.top + (endTurn === 180 || endTurn === 270 ? to.height : 0)}px`,
        '--flight-turn': `${endTurn}deg`,
        '--flight-scale-x': (sideways ? to.height : to.width) / width,
        '--flight-scale-y': (sideways ? to.width : to.height) / height,
      } as CSSProperties);
    }
    // This effect depends on the current queued item, not the latest poll.
    // Appending new snapshots never restarts this item's 190ms clock.
    timer.current = window.setTimeout(
      () => {
        timer.current = undefined;
        target?.classList.remove('discard-queued');
        if (target) hiddenTargets.current.delete(target);
        playTileSound(soundRef.current);
        active.current = null;
        setMotion(null);
        setFlightStyle(null);
        const hold = queue.current.length ? null : postDiscardHand(motion, latest.current);
        if (hold) {
          heldHand.current = hold;
          setObservation(hold);
          // The tile has already landed. Only the empty hand slot remains.
          holdTimer.current = window.setTimeout(showNext, OPPONENT_HAND_HOLD_MS);
        } else showNext();
      },
      reducedMotion ? 0 : OPPONENT_DISCARD_FLIGHT_MS,
    );
    return () => window.clearTimeout(timer.current);
  }, [motion, reducedMotion, showNext]);

  useLayoutEffect(
    () => () => {
      window.clearTimeout(timer.current);
      window.clearTimeout(holdTimer.current);
      revealTargets();
    },
    [revealTargets],
  );
  const visible = motion?.player ?? observation?.player ?? shown;
  const vacantIndex = motion?.sourceIndex ?? observation?.vacantIndex;
  const order = Array.from({ length: visible.concealedCount }, (_, i) => i);
  // Keep the separated drawn tile on the right even for a restored snapshot.
  if (visible.drawnIndex !== null && order.includes(visible.drawnIndex)) {
    order.splice(order.indexOf(visible.drawnIndex), 1);
    order.push(visible.drawnIndex);
  }
  return (
    <>
      <div
        ref={handRef}
        className={`opponent-concealed ${observation ? 'opponent-observing' : ''}`}
        aria-label="对手手牌"
      >
        {order.map((i) => (
          <span
            key={i}
            data-hand-index={i}
            className={`opponent-card ${i === visible.drawnIndex ? 'opponent-drawn' : ''} ${i === vacantIndex ? 'opponent-card-out' : ''}`}
            aria-hidden={i === vacantIndex || undefined}
          >
            {i === vacantIndex ? (
              <span className="opponent-card-gap" />
            ) : (
              <Tile code={visible.hand?.[i]} back={!visible.hand} small />
            )}
          </span>
        ))}
      </div>
      {motion &&
        flightStyle &&
        createPortal(
          <div
            key={`${round}-${motion.riverIndex}`}
            className="opponent-discard-flight"
            style={flightStyle}
            aria-hidden="true"
          >
            <div className="flight-back">
              <Tile back small />
            </div>
            <div className="flight-face">
              <Tile code={motion.tile} back={motion.hidden} small />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
