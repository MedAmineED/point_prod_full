import type { Metadata } from 'next';
import { Big_Shoulders, Schibsted_Grotesk } from 'next/font/google';
import { THEME_SCRIPT } from '@/lib/theme';
import './globals.css';

const board = Big_Shoulders({ subsets: ['latin'], weight: ['600', '700', '800'], variable: '--font-board' });
const ui = Schibsted_Grotesk({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-ui' });

export const metadata: Metadata = {
  title: 'Point Prod · live by Hope',
  description: 'Production des équipes, mise à jour par le robot et publiée par les admins.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={`${board.variable} ${ui.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
