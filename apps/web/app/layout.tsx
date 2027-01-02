import type { Metadata } from 'next';
import { I18nProvider } from '@/components/i18n';
import { ThemeProvider } from '@/components/theme';
import { UpdateBanner } from '@/components/shell/update-banner';
import { BOOT_SCRIPT } from '@/lib/theme';
import './globals.css';
import './experience.css';
import './motion-art.css';
import './story.css';
import './story-looks.css';
import './fields.css';
import './auth.css';

export const metadata: Metadata = {
  title: 'SampTrek · Sampledge',
  description: 'SampTrek by Sampledge. Projects on track: research project management and fieldwork automation.',
  applicationName: 'SampTrek',
  // The application itself stays out of search engines; website and sign-in pages opt in (lib/site-seo.ts).
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The theme engine sets attributes and CSS variables on <html> before hydration.
    <html lang="en" data-theme="nebula" data-vivid="on" data-backdrop="aurora" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />
        <link rel="preload" href="/fonts/ibm-plex-sans-latin-400-normal.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/ibm-plex-sans-latin-600-normal.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
      </head>
      <body className="min-h-screen font-sans">
        <ThemeProvider>
          <I18nProvider>{children}</I18nProvider>
          <UpdateBanner />
        </ThemeProvider>
      </body>
    </html>
  );
}
