import { pageMetadata } from '@/lib/site-seo';

export async function generateMetadata() {
  return pageMetadata('login', { title: 'Sign in to SampTrek | Research Project Management', description: 'Sign in to SampTrek to manage survey projects, fieldwork, vendors, reports and invoices.', path: '/login', keywords: [], noindex: false });
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
