/**
 * Wally, from the original RogueTrader, with labels that only show real,
 * live numbers from the public record (or "—" until there are some).
 */
import { useState } from 'react';
import type { Scoreboard } from '../services/callRecord.ts';
import { WALRUS_NETWORK_LABEL } from '../services/morseRead.ts';
import type { Theme } from './theme.ts';

const SRC = { dark: '/mascot/walrus-sentinel-2.png', light: '/mascot/walrus-sentinel-light-1.png' };

function Chip({
  title,
  sub,
  side,
  pos,
  active,
  good = false
}: {
  title: string;
  sub: string;
  side: 'left' | 'right';
  pos: string;
  active: boolean;
  good?: boolean;
}) {
  const dot = (
    <div className="relative h-px w-3 bg-line-2 sm:w-8">
      <div
        className={`absolute top-[-2px] size-1.5 rounded-full transition-colors ${side === 'left' ? 'right-0' : 'left-0'} ${
          active ? 'bg-fg' : 'bg-fg-3'
        }`}
      />
    </div>
  );
  return (
    <div
      className={`pointer-events-none absolute z-20 flex items-center gap-1 sm:gap-1.5 ${pos} ${
        side === 'left' ? 'left-0 sm:-left-6' : 'right-0 sm:-right-6'
      }`}
    >
      {side === 'right' && dot}
      <div className={`flex flex-col ${side === 'left' ? 'items-end' : 'items-start'}`}>
        <span
          className={`keycap text-xs transition-colors duration-200 ${active ? 'border-line-2 text-fg' : ''}`}
        >
          {title}
        </span>
        <span className={`hidden font-mono text-xs sm:block ${good ? 'text-pos' : 'text-fg-3'}`}>{sub}</span>
      </div>
      {side === 'left' && dot}
    </div>
  );
}

export function ArcMascot({ theme, score }: { theme: Theme; score: Scoreboard | null }) {
  const [hover, setHover] = useState(false);
  const improvement =
    score?.improvementPct == null ? '—' : `${score.improvementPct > 0 ? '+' : ''}${score.improvementPct}%`;
  return (
    <div
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onTouchStart={() => setHover(true)}
      onTouchEnd={() => setHover(false)}
      className="relative mx-auto flex w-full max-w-[420px] select-none flex-col items-center justify-center pt-2 sm:pt-4"
    >
      <div className="relative flex w-full items-center justify-center">
        <div className="relative z-10 w-full max-w-[250px] sm:max-w-[340px]">
          <img
            key={theme}
            src={SRC[theme]}
            alt="Wally, RogueTrader's risk checker"
            className="pointer-events-none h-auto w-full object-contain"
            loading="eager"
          />
        </div>

        <Chip side="left" pos="top-[16%]" active={hover} title="Paid on Arc" sub="0.05 USDC per check" />
        <Chip
          side="left"
          pos="bottom-[26%]"
          active={hover}
          title={`${score?.calls ?? '—'} calls locked`}
          sub={`on ${WALRUS_NETWORK_LABEL}`}
        />
        <Chip side="right" pos="top-[18%]" active={hover} title="Locked first" sub="before you see it" />
        <Chip
          side="right"
          pos="bottom-[24%]"
          active={hover}
          title={`${score?.graded ?? '—'} graded`}
          sub={`memory vs none: ${improvement}`}
          good={!!score?.improvementPct && score.improvementPct > 0}
        />
      </div>

      <div className="mt-3 flex flex-col items-center gap-1 text-center">
        <div
          className="text-sm text-fg"
        >
          <span className="font-medium">Wally</span>, <span className="text-fg-2">{hover ? 'keeping score' : 'the risk checker'}</span>
        </div>
        <span className="text-xs text-fg-3">Every call locked, graded and public</span>
      </div>
    </div>
  );
}
