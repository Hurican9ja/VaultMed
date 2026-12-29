import { useEffect, useState } from 'react';
import { getMemberAvatarTone, getMemberInitials } from '../lib/memberColors';
import { resolveAvatarUrl, type AccountProfile } from '../lib/profiles';

export function UserAvatar({
  profile,
  seedId,
  name,
  size = 'md',
  className = '',
}: {
  profile?: Pick<AccountProfile, 'avatar_path' | 'avatar_url'> | null;
  seedId?: string | null;
  name?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}) {
  const [imgUrl, setImgUrl] = useState<string | null>(profile?.avatar_url ?? null);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
    if (!profile) {
      setImgUrl(null);
      return;
    }
    let cancelled = false;
    void resolveAvatarUrl(profile).then((url) => {
      if (!cancelled) setImgUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [profile?.avatar_path, profile?.avatar_url]);

  const dims =
    size === 'xs'
      ? 'w-7 h-7 text-[10px]'
      : size === 'sm'
        ? 'w-9 h-9 text-xs'
        : size === 'lg'
          ? 'w-14 h-14 text-base'
          : size === 'xl'
            ? 'w-20 h-20 text-xl'
            : 'w-10 h-10 text-xs';

  const tone = getMemberAvatarTone(seedId || name || 'user');
  const initials = getMemberInitials(name || '?');

  if (imgUrl && !imgFailed) {
    return (
      <img
        src={imgUrl}
        alt={name || 'Profile picture'}
        onError={() => setImgFailed(true)}
        className={`${dims} rounded-full object-cover border border-slate-200 bg-slate-100 shrink-0 ${className}`}
      />
    );
  }

  return (
    <span
      className={`${dims} rounded-full border font-bold inline-flex items-center justify-center shrink-0 ${tone} ${className}`}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}
