import type { Metadata } from 'next';
import './console.css';

export const metadata: Metadata = { title: 'SampTrek Console Admin', robots: { index: false, follow: false } };

export default function ConsoleRoot({ children }: { children: React.ReactNode }) {
  return children;
}
