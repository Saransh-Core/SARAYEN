'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { Role } from '../domain/types';
import { emptySession, type AgentReply, type AgentSession } from './types';

export interface ChatMessage {
  id: string;
  from: 'user' | 'agent';
  text: string;
  at: number;
  source?: 'voice' | 'typed';
  reply?: Pick<AgentReply, 'status' | 'tool' | 'provider' | 'usedFallback' | 'fallbackReason' | 'href' | 'recordId' | 'lang'>;
}

type Sessions = Record<Role, AgentSession>;
type Chats = Record<Role, ChatMessage[]>;

const ROLES: Role[] = ['distributor', 'salesman', 'retailer', 'delivery'];
const blankSessions = (): Sessions => Object.fromEntries(ROLES.map((r) => [r, emptySession(r)])) as Sessions;
const blankChats = (): Chats => Object.fromEntries(ROLES.map((r) => [r, [] as ChatMessage[]])) as Chats;

interface AgentStore {
  /** Each role has its own session: context is never shared between roles. */
  session: (role: Role) => AgentSession;
  chat: (role: Role) => ChatMessage[];
  setSession: (role: Role, s: AgentSession) => void;
  push: (role: Role, ...m: ChatMessage[]) => void;
  clear: (role: Role) => void;
  resetAll: () => void;
}

const Ctx = createContext<AgentStore | null>(null);
const MAX_MESSAGES = 40;

export function AgentProvider({ children }: { children: ReactNode }) {
  const [sessions, setSessions] = useState<Sessions>(blankSessions);
  const [chats, setChats] = useState<Chats>(blankChats);
  const setSession = useCallback((role: Role, s: AgentSession) => setSessions((cur) => ({ ...cur, [role]: s })), []);
  const push = useCallback((role: Role, ...m: ChatMessage[]) => setChats((cur) => ({ ...cur, [role]: [...cur[role], ...m].slice(-MAX_MESSAGES) })), []);
  const clear = useCallback((role: Role) => {
    setSessions((cur) => ({ ...cur, [role]: emptySession(role) }));
    setChats((cur) => ({ ...cur, [role]: [] }));
  }, []);
  const resetAll = useCallback(() => {
    setSessions(blankSessions());
    setChats(blankChats());
  }, []);
  const value = useMemo<AgentStore>(() => ({ session: (r) => sessions[r], chat: (r) => chats[r], setSession, push, clear, resetAll }), [sessions, chats, setSession, push, clear, resetAll]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAgentStore(): AgentStore {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAgentStore must be used inside AgentProvider');
  return v;
}
