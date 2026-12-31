import type { SectionId } from '@/lib/sections';

/**
 * SampTrek's 3D pictures (docs/EXPERIENCE_REDESIGN.md). They are still WebP images drawn by tools/art
 * (about 10 KB each), so no 3D library ever loads in the browser. Every section has one, plus a few
 * objects for the public website and empty states.
 */
export type ArtName = SectionId | 'gate' | 'quota' | 'link' | 'survey' | 'rocket' | 'team' | 'bell' | 'time' | 'trophy' | 'database' | 'mail' | 'empty' | 'import';

export const artSrc = (name: ArtName) => `/art/prop-${name}.webp`;

/** A decorative picture: empty alt text unless it carries meaning. */
export function Art({ name, className, alt = '', eager }: { name: ArtName; className?: string; alt?: string; eager?: boolean }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={artSrc(name)} alt={alt} width={420} height={420} loading={eager ? 'eager' : 'lazy'} decoding="async" draggable={false} className={className} />;
}
