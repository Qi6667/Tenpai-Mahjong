export function Icon({
  name,
}: {
  name: 'sound' | 'mute' | 'share' | 'arrow' | 'close' | 'chevron' | 'help';
}) {
  const paths = {
    sound: (
      <>
        <path d="M11 5 6 9H3v6h3l5 4V5Z" />
        <path d="M15 8q5 4 0 8M18 5q8 7 0 14" />
      </>
    ),
    mute: (
      <>
        <path d="M11 5 6 9H3v6h3l5 4V5Z" />
        <path d="m16 9 6 6m0-6-6 6" />
      </>
    ),
    share: (
      <>
        <path d="M12 15V3m-4 4 4-4 4 4M5 12v8h14v-8" />
      </>
    ),
    arrow: (
      <>
        <path d="M4 12h16m-6-6 6 6-6 6" />
      </>
    ),
    close: <path d="m6 6 12 12M6 18 18 6" />,
    chevron: <path d="m8 5 7 7-7 7" />,
    help: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4m0 3h.01" />
      </>
    ),
  };
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

export function Rules({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        className="rules-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rules-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button className="icon-button modal-close" onClick={onClose} aria-label="关闭规则">
          <Icon name="close" />
        </button>
        <h2 id="rules-title">双人麻将规则</h2>
        <ol className="rules-list">
          <li>
            <b>先听的人，成为进攻方</b>
            <p>
              轮流摸打，可以吃、碰、杠。门清可立直，副露后可宣告听牌。不能假听或振听，允许空听。双方各摸满
              18 巡仍无人宣告则流局。
            </p>
          </li>
          <li>
            <b>两次猜牌，五张进攻</b>
            <p>
              防守方依次猜两种牌，猜中任一听口则亮牌流局。都猜错后，进攻方逐张连摸五张；手牌锁定，允许跳过低分自摸，再进入下一轮猜牌。
            </p>
          </li>
          <li>
            <b>只计自摸，分数只加不减</b>
            <p>
              按四人日麻自摸总额给和牌者加分，场风固定东，庄家东、闲家西。每人有十根立直棒，单独记录。只有闲家自摸后换庄。
            </p>
          </li>
          <li>
            <b>限时之内，得分高者胜</b>
            <p>
              房主选择总时长与有赤或无赤；有赤时五万、五筒、五索各有一张赤牌。时间结束时，已掷骰开局的一局继续打完。点数相同则平局。
            </p>
          </li>
        </ol>
        <p className="rules-footnote">
          关闭页面不会主动离席。在座位保留时间内重新打开同一链接，可自动回到原座位。点击「离席」会释放座位并结束当前对局。
        </p>
        <button className="button button-primary" onClick={onClose}>
          关闭
        </button>
      </section>
    </div>
  );
}
