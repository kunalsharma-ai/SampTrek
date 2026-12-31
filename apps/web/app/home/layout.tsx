import type { Metadata } from 'next';
import './site.css';

export const metadata: Metadata = {
  title: 'SampTrek: research project and fieldwork management',
  description: 'Run multi-country surveys from the won bid to the paid invoice: projects, vendors, survey links, respondent security, live fieldwork, quotas, reports and invoices in one workspace. By Sampledge.',
  openGraph: { title: 'SampTrek: Projects on track', description: 'Research project and fieldwork management by Sampledge.', images: ['/site/screens/dashboard.webp'] },
};

export default function HomeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
