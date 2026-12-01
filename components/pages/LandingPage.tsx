'use client';

import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { ArrowDown, ArrowRight, ChevronDown, ChevronUp, Mic, Store, Truck, Users, Warehouse } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { getDataMode } from '../../lib/data/mode';
import { PERSONAS, ROLES } from '../../lib/personas';
import { getWebGLCapabilities } from '../../lib/three/webglGuard';
import type { WarehouseStationInfo } from '../three/LandingWarehouseScene';
import { LogoMark } from '../ui/Logo';

const LandingWarehouseScene = dynamic(() => import('../three/LandingWarehouseScene'), { ssr: false });

const ICON = { distributor: Warehouse, salesman: Users, retailer: Store, delivery: Truck } as const;

const CAMERA_VIEWS = [
  { id: 'scroll', label: 'Auto Scroll', preset: null },
  { id: 'hero', label: '01. Warehouse', preset: 0 },
  { id: 'conveyor', label: '02. Conveyors', preset: 1 },
  { id: 'voice', label: '03. Voice Nexus', preset: 2 },
  { id: 'mezzanine', label: '04. Mezzanine', preset: 3 },
] as const;

export function LandingPage() {
  const isPostgres = getDataMode() === 'postgres';
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollProgressRef = useRef(0);
  const [enable3D, setEnable3D] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const [presetIndex, setPresetIndex] = useState<number | null>(null);
  const [dockOpen, setDockOpen] = useState(true);
  const [station, setStation] = useState<WarehouseStationInfo | null>(null);

  useEffect(() => {
    const caps = getWebGLCapabilities();
    // Provide lightweight architectural fallback on mobile viewports, low-power devices, or reduced motion
    setEnable3D(caps.supported && !caps.isMobileViewport && !caps.isLowPower && !caps.prefersReducedMotion);
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    gsap.registerPlugin(ScrollTrigger);

    const ctx = gsap.context(() => {
      // Scrub 3D warehouse camera progress smoothly across the entire page scroll
      ScrollTrigger.create({
        trigger: root,
        start: 'top top',
        end: 'bottom bottom',
        scrub: 0.6,
        onUpdate: (self) => {
          scrollProgressRef.current = self.progress;
        },
      });

      if (!prefersReduced) {
        gsap.utils.toArray<HTMLElement>('.gsap-reveal').forEach((el) => {
          gsap.fromTo(
            el,
            { y: 26, opacity: 0 },
            {
              y: 0,
              opacity: 1,
              duration: 0.7,
              ease: 'power3.out',
              scrollTrigger: {
                trigger: el,
                start: 'top 84%',
                once: true,
              },
            },
          );
        });
      }
    }, root);

    return () => ctx.revert();
  }, []);

  return (
    <div ref={rootRef} className="landing-root">
      {/* Immersive 3D Futuristic Distribution Warehouse Backdrop */}
      <div className="landing-stage" data-ready={sceneReady ? '1' : '0'}>
        {!sceneReady && <div className="landing-fallback-grid" aria-hidden />}
        {enable3D && (
          <LandingWarehouseScene
            scrollProgressRef={scrollProgressRef}
            presetIndex={presetIndex}
            onStationSelect={setStation}
            onReady={() => setSceneReady(true)}
          />
        )}
        <div className="landing-scrim" aria-hidden />
      </div>

      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="landing-nav" data-interactive-ui>
        <Link href="/" className="landing-nav-brand" aria-label="SUTR home">
          <LogoMark size={30} animate />
          <span>SUTR</span>
        </Link>

        <nav className="landing-nav-links" aria-label="Primary navigation">
          <a href="#architecture">Architecture</a>
          <a href="#voice-ai">Voice AI</a>
          <a href="#workspaces">Workspaces</a>
          <Link href="/sign-in">Sign in</Link>
        </nav>

        <a className="landing-nav-cta" href={isPostgres ? '/sign-in' : '#workspaces'}>
          Explore SUTR
          <ArrowRight size={14} aria-hidden />
        </a>
      </header>

      {/* Multi-Section Scroll Narrative */}
      <main className="landing-content">
        {/* Section 1: Hero Warehouse */}
        <section className="landing-section" aria-label="Hero">
          <div className="landing-hero-copy" data-interactive-ui>
            <div className="landing-kicker">
              <span>Voice-First Distribution Operating System</span>
              <span aria-hidden>·</span>
              <span>{isPostgres ? 'Local PostgreSQL Mode' : 'Interactive Platform'}</span>
            </div>

            <h1 className="landing-title">
              Distribution. <em>Reimagined.</em>
            </h1>

            <p className="landing-lede">
              The intelligent operating system for modern distribution. Unifying warehouse stock, field sales, retail ordering, and last-mile delivery into one voice-driven industrial platform.
            </p>

            <div className="landing-cta-row">
              <a href={isPostgres ? '/sign-in' : '#workspaces'} className="landing-btn-primary">
                Explore SUTR
                <ArrowRight size={16} aria-hidden />
              </a>
              <a href="#architecture" className="landing-btn-secondary">
                Discover the Platform
                <ArrowDown size={15} aria-hidden />
              </a>
            </div>

            <div className="landing-hero-meta">
              <span>4 Connected Role Workspaces</span>
              <span aria-hidden>·</span>
              <span>Hindi, Hinglish &amp; English Voice AI</span>
              <span aria-hidden>·</span>
              <span>Real-Time Stock &amp; Ledger Control</span>
            </div>
          </div>
        </section>

        {/* Section 2: Automated Distribution Architecture */}
        <section id="architecture" className="landing-section chapter-section-right" aria-labelledby="arch-heading">
          <article className="chapter-panel gsap-reveal" data-interactive-ui>
            <span className="chapter-index">01. Operational Architecture</span>
            <h2 id="arch-heading" className="chapter-title">
              Every order, carton, and rupee locked in real time.
            </h2>
            <p className="chapter-body">
              From the moment a salesman or shopkeeper confirms an order, SUTR orchestrates packing queues, deducts dispatch inventory atomically, applies active trade schemes, and reconciles GST-ready invoices without spreadsheets or WhatsApp guesswork.
            </p>
            <dl className="chapter-metrics">
              <div>
                <dt>Workflow Stages</dt>
                <dd>6 Live</dd>
              </div>
              <div>
                <dt>Stock Guard</dt>
                <dd>Atomic</dd>
              </div>
              <div>
                <dt>Discrepancies</dt>
                <dd>Auto-Credited</dd>
              </div>
            </dl>
          </article>
        </section>

        {/* Section 3: Voice AI Intelligence */}
        <section id="voice-ai" className="landing-section" aria-labelledby="voice-heading">
          <article className="chapter-panel gsap-reveal" data-interactive-ui>
            <span className="chapter-index">02. Voice Intelligence Layer</span>
            <h2 id="voice-heading" className="chapter-title">
              Speak naturally across the godown and the route.
            </h2>
            <p className="chapter-body">
              Built for real Indian distribution floors. Distributors, salesmen, retailers, and delivery riders can speak in Hindi, Hinglish, or English—while strict confirmation gates guarantee no stock or order changes until explicitly approved.
            </p>
            <ul className="chapter-list">
              <li>
                <strong>Order Booking</strong>
                <span>“10 carton Maggi aur 5 Fortune oil bhej do”</span>
              </li>
              <li>
                <strong>Stock Telemetry</strong>
                <span>“Atta aur Surf Excel ka stock check karo”</span>
              </li>
              <li>
                <strong>Delivery Recording</strong>
                <span>“Sharma Kirana ko 8 delivered, 2 damaged”</span>
              </li>
            </ul>
            <div>
              <Link href={isPostgres ? '/sign-in' : '/distributor/voice'} className="landing-btn-secondary">
                <Mic size={15} aria-hidden />
                Launch Voice Chamber
              </Link>
            </div>
          </article>
        </section>

        {/* Section 4: Interactive 4-Role Entry Hub */}
        <section id="workspaces" className="landing-section" aria-labelledby="roles-heading">
          <div className="landing-hub gsap-reveal" data-interactive-ui>
            <div className="landing-hub-head">
              <div>
                <span className="chapter-index">03. Role Command Workspaces</span>
                <h2 id="roles-heading" className="chapter-title">
                  {isPostgres ? 'Sign in to your operational workspace.' : 'Enter SUTR from any role in the chain.'}
                </h2>
              </div>
              <p className="chapter-body" style={{ maxWidth: '42ch' }}>
                {isPostgres
                  ? 'Authenticated Local PostgreSQL workspace. Your assigned membership determines your tenant and role permissions.'
                  : 'Select a role below to explore live 3D warehouse operations, inventory racks, route topology, and voice ordering.'}
              </p>
            </div>

            {isPostgres ? (
              <div className="landing-cta-row">
                <Link className="landing-btn-primary" href="/sign-in">
                  Sign in to SUTR
                  <ArrowRight size={16} aria-hidden />
                </Link>
                <Link className="landing-btn-secondary" href="/sign-up">
                  Create local account
                </Link>
              </div>
            ) : (
              <ul className="role-grid">
                {ROLES.map((r) => {
                  const Icon = ICON[r];
                  const p = PERSONAS[r];
                  return (
                    <li key={r}>
                      <Link href={`/${r}/overview`} className="role-card">
                        <span className="role-icon">
                          <Icon size={20} strokeWidth={1.6} aria-hidden />
                        </span>
                        <span className="role-body">
                          <b>{p.title.split(' · ')[0]}</b>
                          <small>{p.blurb}</small>
                          <em>{p.name}</em>
                        </span>
                        <ArrowRight size={17} className="role-arrow" aria-hidden />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}

            <footer className="landing-foot">
              <span>SUTR Distribution OS · {isPostgres ? 'Local PostgreSQL Edition' : 'Interactive Demo Session · Fictional Business Data'}</span>
              <div className="landing-foot-links">
                <Link href="/sign-in">Account Sign In</Link>
                <Link href="/workspace">Workspace Status</Link>
              </div>
            </footer>
          </div>
        </section>
      </main>

      {/* Collapsible Bottom 3D Camera & Station Inspection Dock */}
      {enable3D && (
        <div className="cinema-dock-wrap" data-interactive-ui>
          <button
            type="button"
            className="cinema-dock-toggle"
            onClick={() => setDockOpen((v) => !v)}
            aria-expanded={dockOpen}
          >
            {dockOpen ? <ChevronDown size={13} aria-hidden /> : <ChevronUp size={13} aria-hidden />}
            {dockOpen ? 'Hide 3D Controls' : 'Show 3D Controls'}
          </button>

          {dockOpen && (
            <div className="cinema-dock" role="toolbar" aria-label="3D Warehouse camera views">
              {CAMERA_VIEWS.map((view) => {
                const active = presetIndex === view.preset;
                return (
                  <button
                    key={view.id}
                    type="button"
                    className={`cinema-dock-btn ${active ? 'is-active' : ''}`}
                    onClick={() => setPresetIndex(view.preset)}
                  >
                    {view.label}
                  </button>
                );
              })}
              {station && (
                <>
                  <span className="cinema-dock-sep" aria-hidden />
                  <span className="cinema-station-readout">
                    <strong>{station.label}</strong>
                    {station.detail}
                  </span>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
