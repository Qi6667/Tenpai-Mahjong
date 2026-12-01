import { CHALLENGE_GOALS, CHALLENGE_LABELS, type ChallengeGoal } from '../../game/four/types';
import './challenge-progress.css';

export function ChallengeProgress({ challenge }: { challenge: [ChallengeGoal[], ChallengeGoal[]] }) {
  return (
    <aside className="challenge-progress-panel" aria-label="队伍闯关进度">
      {challenge.map((completed, team) => (
        <section key={team} className="challenge-team" data-team={team} aria-label={`${team === 0 ? '甲' : '乙'}队，已完成${completed.length}关`}>
          <header><b>{team === 0 ? '甲队' : '乙队'}</b><span>{completed.length} / 5</span></header>
          <ol className="challenge-scrolls">
            {CHALLENGE_GOALS.map((goal) => (
              <li key={goal} className={`challenge-scroll${completed.includes(goal) ? ' is-cleared' : ''}`}
                data-goal={goal} data-completed={completed.includes(goal)}
                aria-label={`${CHALLENGE_LABELS[goal]}，${completed.includes(goal) ? '已完成' : '未完成'}`}>
                <span aria-hidden="true">{CHALLENGE_LABELS[goal]}</span>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </aside>
  );
}
