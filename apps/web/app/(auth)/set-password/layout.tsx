import { pageMetadata } from '@/lib/site-seo';

export async function generateMetadata() {
  return pageMetadata('set-password', { title: 'Choose your SampTrek password', description: 'Set the password for your SampTrek account.', path: '/set-password', keywords: [], noindex: true });
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
