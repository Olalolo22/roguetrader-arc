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
          active ? 'bg-pos shadow-[0_0_6px_#4cc38a]' : 'bg-fg'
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
          className={`keycap text-[9px] transition-colors duration-200 sm:text-xs ${
            active ? 'border-pos text-pos shadow-[0_0_8px_rgba(76,195,138,0.3)]' : ''
          }`}
        >
          {title}
        </span>
        <span className={`font-mono text-[8px] sm:text-[9px] ${good ? 'text-pos' : 'text-fg-3'}`}>{sub}</span>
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
        <div
          className={`pointer-events-none absolute bottom-4 h-8 w-44 rounded-full bg-black/15 blur-xl transition-all duration-300 dark:bg-black/70 sm:bottom-6 sm:w-64 ${
            hover ? 'scale-105 opacity-90' : 'opacity-60'
          }`}
          aria-hidden
        />
        <div
          className={`pointer-events-none absolute top-12 size-48 rounded-full blur-2xl transition-opacity duration-500 sm:top-16 sm:size-56 ${
            hover ? 'bg-pos/30 opacity-100' : 'opacity-0'
          }`}
          aria-hidden
        />
        <div className="relative z-10 w-full max-w-[250px] sm:max-w-[340px]">
          <img
            key={theme}
            src={SRC[theme]}
            alt="Wally, RogueTrader's risk checker"
            className={`pointer-events-none h-auto w-full object-contain drop-shadow-[0_18px_24px_rgba(0,0,0,0.12)] transition-transform duration-300 dark:drop-shadow-[0_25px_35px_rgba(0,0,0,0.55)] ${
              hover ? 'scale-[1.02]' : ''
            }`}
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
          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 font-mono text-xs backdrop-blur-sm transition-all duration-200 ${
            hover ? 'border-pos bg-pos/15 text-pos' : 'border-line bg-raised/80 text-fg'
          }`}
        >
          <span className={`size-2 rounded-full bg-pos ${hover ? 'animate-ping' : ''}`} />
          <span className="font-medium">Wally</span>
          <span className="text-fg-3">·</span>
          <span className={hover ? 'text-pos' : 'text-fg-2'}>{hover ? 'Keeping score' : 'Risk checker'}</span>
        </div>
        <span className="font-mono text-[10px] tracking-tight text-fg-3">Every call locked, graded and public</span>
      </div>
    </div>
  );
}
