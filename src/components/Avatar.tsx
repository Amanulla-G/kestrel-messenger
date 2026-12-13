import React, { useState } from 'react';
import { Users } from 'lucide-react';

interface AvatarProps {
  name: string;
  photoURL?: string;
  isGroup?: boolean;
  isOnline?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg' | 'xl', string> = {
  sm: 'w-9 h-9 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-11 h-11 text-sm',
  xl: 'w-20 h-20 text-xl',
};

export const Avatar: React.FC<AvatarProps> = ({
  name,
  photoURL,
  isGroup = false,
  isOnline = false,
  size = 'md',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  const initials = (name || 'O')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase() || 'O';

  return (
    <div className="relative inline-flex shrink-0">
      {isGroup ? (
        <div
          className={`${SIZE_CLASSES[size]} rounded-2xl bg-teal-700/12 dark:bg-teal-500/15 text-teal-800 dark:text-teal-300 flex items-center justify-center font-semibold border border-teal-700/15 dark:border-teal-400/20`}
        >
          <Users className={size === 'xl' ? 'w-8 h-8' : 'w-5 h-5'} />
        </div>
      ) : photoURL && !imgFailed ? (
        <img
          src={photoURL}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`${SIZE_CLASSES[size]} rounded-2xl object-cover bg-zinc-200 dark:bg-zinc-800 ring-1 ring-black/5 dark:ring-white/10`}
        />
      ) : (
        <div
          className={`${SIZE_CLASSES[size]} rounded-2xl bg-teal-700/12 dark:bg-teal-500/15 text-teal-800 dark:text-teal-300 flex items-center justify-center font-semibold font-display border border-teal-700/15 dark:border-teal-400/20`}
        >
          {initials}
        </div>
      )}

      {isOnline && (
        <span
          aria-label="Online"
          className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-teal-500 ring-2 ring-white dark:ring-[#0F1418]"
        />
      )}
    </div>
  );
};
