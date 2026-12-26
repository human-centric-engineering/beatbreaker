'use client';

import { Video } from 'lucide-react';

import { type Segment, Segmented } from '@/components/app/studio/segmented';
import type { StageView } from '@/lib/app/breaks/browser-keys';
import { cn } from '@/lib/utils';

/** The drum clef on a staff, as the corner chart draws it: the chart. */
export function DrumClef({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M2 4.5h20M2 8.25h20M2 12h20M2 15.75h20M2 19.5h20"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        opacity="0.75"
      />
      <path d="M6.5 8.25v7.5M11 8.25v7.5" stroke="currentColor" strokeWidth="3" />
    </svg>
  );
}

/** Three hits joined round a bar: the circle view. */
function CircleMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="1.4" opacity="0.75" />
      <path
        d="M12 2.5 20.2 16.8 5.3 18.7Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const face = (icon: React.ReactNode, name: string) => (
  <>
    {icon}
    <span className="player-view-face">{name}</span>
  </>
);

const VIEWS: Segment<StageView>[] = [
  { value: 'chart', label: 'Chart', face: face(<DrumClef />, 'Chart'), title: 'The whole chart' },
  {
    value: 'drummer',
    label: 'Drummer',
    face: face(<Video size={18} />, 'Drummer'),
    title: 'Watch a drummer play it, in 3D',
  },
  {
    value: 'circle',
    label: 'Circle',
    face: face(<CircleMark />, 'Circle'),
    title: 'The bar as a circle, its hits round the rim',
  },
];

/**
 * What the stage shows (D90): the chart, the drummer or the circle. One switch
 * in every view, so from each the other two are one press away. A phone has
 * Show over the stage instead, since it has no player's bar.
 */
export function ViewPick({
  value,
  onChange,
  className,
}: {
  value: StageView;
  onChange: (view: StageView) => void;
  className?: string;
}) {
  return (
    <Segmented
      label="View"
      small
      className={cn('player-seg player-views', className)}
      options={VIEWS}
      value={value}
      onChange={onChange}
    />
  );
}
