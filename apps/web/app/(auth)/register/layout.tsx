import { pageMetadata } from '@/lib/site-seo';

export async function generateMetadata() {
  return pageMetadata('register', { title: 'Create a SampTrek Account | Start Managing Research Projects', description: 'Register your company for SampTrek in three short steps: research project management and fieldwork software by Sampledge.', path: '/register', keywords: [], noindex: false });
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
