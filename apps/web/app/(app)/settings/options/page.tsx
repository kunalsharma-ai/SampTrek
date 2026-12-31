'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Loading } from '@/components/ui';

/** Dropdown options moved into Master data (docs/MASTER_DATA.md); old links land there. */
export default function DropdownOptionsMoved() {
  const router = useRouter();
  useEffect(() => { router.replace('/settings/master-data'); }, [router]);
  return <Loading label="Opening Master data" />;
}
