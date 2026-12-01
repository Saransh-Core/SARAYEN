'use client';

import { LazyMotion, MotionConfig, domAnimation } from 'motion/react';
import type { ReactNode } from 'react';
import { AgentProvider } from '../lib/agent/AgentProvider';
import { DemoProvider } from '../lib/store/DemoProvider';
import { CursorHalo } from './shell/CursorHalo';
import { ToastProvider } from './ui/Toast';

/** LazyMotion keeps the animation bundle small; reducedMotion="user" respects the OS setting. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">
        <DemoProvider>
          <AgentProvider>
            <ToastProvider>
              {children}
              <CursorHalo />
            </ToastProvider>
          </AgentProvider>
        </DemoProvider>
      </MotionConfig>
    </LazyMotion>
  );
}
