'use client';

import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Role } from '../../lib/domain/types';

export const OPEN_GUIDE_EVENT = 'sutr:open-guide';

const GUIDE_CONTENT: Record<Role, { title: string; summary: string; steps: [string, string, string] }> = {
  distributor: {
    title: 'Welcome to your godown workspace',
    summary: 'Everything from new orders to stock counts and customer payments stays in one place.',
    steps: [
      'Approve new orders and check stock',
      'Assign ready cartons to delivery partners',
      'Verify customer payments as they arrive',
    ],
  },
  salesman: {
    title: 'Your daily field route, simplified',
    summary: 'Track your daily sales target, mark each shop visit, and book orders by typing or speaking.',
    steps: [
      'Check your assigned shops and due balances',
      'Mark each visit as started or completed',
      'Book orders directly or via Hindi/English voice',
    ],
  },
  retailer: {
    title: 'Order wholesale stock in minutes',
    summary: 'Browse wholesale packs, use quick repeat recommendations, and follow your delivery.',
    steps: [
      'Pick products or tap your usual items to reorder',
      'Check free-unit offers applied automatically',
      'Track delivery status and report payments',
    ],
  },
  delivery: {
    title: 'Clear stops, accurate delivery records',
    summary: 'See every shop address, phone number, and carton list. Record short or damaged items right at the shop.',
    steps: [
      'Open your next assigned delivery stop',
      'Enter actual cartons delivered and flag damage',
      'Submit so the bill adjusts automatically',
    ],
  },
};

export function OnboardingGuide({ role }: { role: Role }) {
  const storageKey = `sutr.guide.dismissed.${role}`;
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      const dismissed = window.localStorage.getItem(storageKey);
      setVisible(dismissed !== '1');
    } catch {
      setVisible(true);
    }

    const onOpen = () => {
      try {
        window.localStorage.removeItem(storageKey);
      } catch {}
      setVisible(true);
    };
    window.addEventListener(OPEN_GUIDE_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_GUIDE_EVENT, onOpen);
  }, [storageKey]);

  const dismiss = () => {
    setVisible(false);
    try {
      window.localStorage.setItem(storageKey, '1');
    } catch {}
  };

  if (!visible) return null;
  const g = GUIDE_CONTENT[role];

  return (
    <section className="onboarding-banner" aria-label="Quick start guide">
      <div className="onboarding-banner-body">
        <h2>{g.title}</h2>
        <p>{g.summary}</p>
        <div className="onboarding-steps">
          {g.steps.map((step, i) => (
            <span key={step}>
              <i>{i + 1}</i>
              {step}
            </span>
          ))}
        </div>
      </div>
      <button type="button" className="icon-btn" aria-label="Dismiss quick start guide" onClick={dismiss}>
        <X size={17} />
      </button>
    </section>
  );
}
