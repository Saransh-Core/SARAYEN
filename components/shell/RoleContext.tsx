'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { Role } from '../../lib/domain/types';
import { PERSONAS, type Persona } from '../../lib/personas';

const RoleContext = createContext<Role | null>(null);

export function RoleProvider({ role, children }: { role: Role; children: ReactNode }) {
  return <RoleContext.Provider value={role}>{children}</RoleContext.Provider>;
}

export function useRole(): Role {
  const r = useContext(RoleContext);
  if (!r) throw new Error('useRole must be used inside RoleProvider');
  return r;
}

export function usePersona(): Persona {
  return PERSONAS[useRole()];
}
