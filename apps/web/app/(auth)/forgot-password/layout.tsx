import { pageMetadata } from '@/lib/site-seo';

export async function generateMetadata() {
  return pageMetadata('forgot-password', { title: 'Reset your SampTrek password', description: 'Get a link to choose a new SampTrek password.', path: '/forgot-password', keywords: [], noindex: true });
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
