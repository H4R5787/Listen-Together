import { getInitials } from '../../lib/format';

const PALETTES = [
  'from-emerald-500/30 to-teal-500/30 text-emerald-200 border-emerald-500/30',
  'from-indigo-500/30 to-violet-500/30 text-indigo-200 border-indigo-500/30',
  'from-amber-500/30 to-orange-500/30 text-amber-200 border-amber-500/30',
  'from-rose-500/30 to-pink-500/30 text-rose-200 border-rose-500/30',
  'from-sky-500/30 to-cyan-500/30 text-sky-200 border-sky-500/30',
];

function pickPalette(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return PALETTES[hash % PALETTES.length]!;
}

interface AvatarProps {
  name: string;
  avatarUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
}

export function Avatar({ name, avatarUrl, size = 'md' }: AvatarProps) {
  const sizeClass =
    size === 'sm' ? 'h-7 w-7 text-xs' : size === 'lg' ? 'h-11 w-11 text-sm' : 'h-9 w-9 text-xs';

  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        className={`${sizeClass} rounded-full object-cover border border-white/15 shrink-0`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} ${pickPalette(name)} rounded-full bg-gradient-to-br border flex items-center justify-center font-semibold shrink-0 select-none`}
      aria-label={name}
    >
      {getInitials(name)}
    </div>
  );
}
