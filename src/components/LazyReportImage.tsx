import { useEffect, useRef, useState, type ReactNode } from 'react';
import { getSignedFileUrl } from '../lib/storage';

/**
 * Viewport-aware signed image loader for mobile PWAs.
 * Avoids firing dozens of Supabase signed-URL calls & decoding off-screen
 * images simultaneously — fetches only when the element nears the viewport.
 */
export function LazyReportImage({
  path,
  alt = '',
  className = '',
  fallback,
}: {
  path: string | null | undefined;
  alt?: string;
  className?: string;
  fallback: ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!path) return;
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [path]);

  useEffect(() => {
    if (!inView || !path) return;
    let active = true;
    void getSignedFileUrl(path)
      .then((signed) => {
        if (active) setUrl(signed);
      })
      .catch(() => {
        // Silent fallback when offline or unavailable
      });
    return () => {
      active = false;
    };
  }, [inView, path]);

  return (
    <div ref={containerRef} className={className}>
      {url ? (
        <img
          src={url}
          alt={alt}
          loading="lazy"
          decoding="async"
          className="w-full h-full object-cover"
        />
      ) : (
        fallback
      )}
    </div>
  );
}
