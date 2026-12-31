'use client';
import { createContext, useContext } from 'react';
import type { Me } from '@/lib/types';

export const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext);
export const canEdit = (me: Me | null) => !!me && ['ADMIN', 'PROJECT_MANAGER'].includes(me.user.role);
/** May add, rename or hide dropdown options and custom fields (feature "Master data", Features & access). */
export const canManageOptions = (me: Me | null) => canEdit(me) && (!me?.features || me.features.web.master_data !== false);
