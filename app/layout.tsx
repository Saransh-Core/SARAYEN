import type { Metadata, Viewport } from 'next';
import { Fraunces, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import { Providers } from '../components/Providers';
import './globals.css';

// Self-hosted at build time: Plus Jakarta Sans for clean operational interfaces, Fraunces selectively for marketing headlines, JetBrains Mono for numbers & SKUs.
const serif = Fraunces({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  style: ['normal', 'italic'],
  variable: '--font-serif',
  display: 'swap',
});
const sans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});
const mono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: { default: 'SUTR — One thread, from godown to gali.', template: '%s · SUTR' },
  description:
    'Voice-first distribution operating system for India’s FMCG ecosystem — connecting distributors, salesmen, shopkeepers, and delivery teams in plain language.',
};

export const viewport: Viewport = { themeColor: '#202725', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${serif.variable} ${sans.variable} ${mono.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
