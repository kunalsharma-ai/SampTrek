import { z } from 'zod';

/**
 * What SampTrek shows of SampConnect's terms (docs/SAMPCONNECT_CHAT.md → Terms at sign-up). The words
 * are written in MADP and served by SampConnect at GET /v1/legal; SampTrek never keeps a copy of its
 * own, so an edit there is an edit here.
 */
const words = z.string().trim().min(1).max(600);
const title = z.object({ title: words });
const text = z.object({
  terms: title,
  offers: title,
  privacy: title,
  consent: z.object({ appSignup: words, appNote: words, appLogin: words }),
});
const live = z.object({ version: z.number().int().min(1), texts: z.object({ en: text, hinglish: text }) });

const DOCS = ['terms', 'offers', 'privacy'] as const;
export interface LegalWords {
  signup: string;
  note: string;
  login: string;
  /** In the order they are shown. */
  links: { id: (typeof DOCS)[number]; title: string; url: string }[];
}
export interface SampConnectLegal { version: number; en: LegalWords; hinglish: LegalWords }

/** `web` is the address people open SampConnect at. Throws when the answer is not what SampConnect sends. */
export function legalView(answer: unknown, web: string): SampConnectLegal {
  const { version, texts } = live.parse(answer);
  const words = (lang: 'en' | 'hinglish'): LegalWords => ({
    signup: texts[lang].consent.appSignup,
    note: texts[lang].consent.appNote,
    login: texts[lang].consent.appLogin,
    links: DOCS.map((id) => ({ id, title: texts[lang][id].title, url: `${web}/terms?lang=${lang}#${id}` })),
  });
  return { version, en: words('en'), hinglish: words('hinglish') };
}
