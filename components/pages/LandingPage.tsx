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
  { id: 'hero', label: '01. Godown Floor', preset: 0 },
  { id: 'conveyor', label: '02. Dispatch Belt', preset: 1 },
  { id: 'voice', label: '03. Voice Desk', preset: 2 },
  { id: 'mezzanine', label: '04. Loading Bay', preset: 3 },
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
    setEnable3D(caps.supported && !caps.isMobileViewport && !caps.isLowPower && !caps.prefersReducedMotion);
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    gsap.registerPlugin(ScrollTrigger);

    const ctx = gsap.context(() => {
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
            { y: 22, opacity: 0 },
            {
              y: 0,
              opacity: 1,
              duration: 0.65,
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
      {/* Photorealistic FMCG Godown Backdrop + Interactive 3D Warehouse Stage */}
      <div className="landing-stage" data-ready={sceneReady ? '1' : '0'}>
        <img
          src="/images/fmcg-warehouse-hero.jpg"
          alt="Modern Indian FMCG wholesale warehouse with steel racks, cardboard cartons, and wooden pallets"
          className="landing-photo-backdrop"
          referrerPolicy="no-referrer"
        />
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

      {/* Top Navigation Bar */}
      <header className="landing-nav" data-interactive-ui>
        <Link href="/" className="landing-nav-brand" aria-label="SUTR home">
          <LogoMark size={30} animate />
          <span>SUTR</span>
        </Link>

        <nav className="landing-nav-links" aria-label="Primary navigation">
          <a href="#how-it-works">How it works</a>
          <a href="#voice-ai">Voice ordering</a>
          <a href="#workspaces">Workspaces</a>
          <Link href="/sign-in">Sign in</Link>
        </nav>

        <a className="landing-nav-cta" href={isPostgres ? '/sign-in' : '#workspaces'}>
          Open Workspace
          <ArrowRight size={14} aria-hidden />
        </a>
      </header>

      {/* Multi-Section Scroll Narrative */}
      <main className="landing-content">
        {/* Section 1: Hero */}
        <section className="landing-section" aria-label="Introduction">
          <div className="landing-hero-copy" data-interactive-ui>
            <div className="landing-kicker">
              <span>Voice-First Distribution Operating System</span>
              <span aria-hidden>·</span>
              <span>{isPostgres ? 'Live PostgreSQL Mode' : 'Interactive Demo'}</span>
            </div>

            <h1 className="landing-title">One thread, from godown to gali.</h1>

            <p className="landing-lede">
              Replace scattered phone calls, WhatsApp messages, and paper registers. SUTR connects your warehouse stock, field salesmen, kirana shopkeepers, and delivery riders in one clear system.
            </p>

            <div className="landing-cta-row">
              <a href={isPostgres ? '/sign-in' : '#workspaces'} className="landing-btn-primary">
                Try a Role Workspace
                <ArrowRight size={16} aria-hidden />
              </a>
              <a href="#how-it-works" className="landing-btn-secondary">
                See how it works
                <ArrowDown size={15} aria-hidden />
              </a>
            </div>

            <div className="landing-hero-meta">
              <span>Built for Indian FMCG Distributors</span>
              <span aria-hidden>·</span>
              <span>Hindi, Hinglish &amp; English Voice</span>
              <span aria-hidden>·</span>
              <span>Accurate Stock, Bills &amp; Khata</span>
            </div>
          </div>
        </section>

        {/* Section 2: Practical Operations */}
        <section id="how-it-works" className="landing-section chapter-section-right" aria-labelledby="arch-heading">
          <article className="chapter-panel gsap-reveal" data-interactive-ui>
            <span className="chapter-index">01. Everyday Distribution Control</span>
            <h2 id="arch-heading" className="chapter-title">
              Every carton, trade scheme, and rupee stays matched.
            </h2>
            <p className="chapter-body">
              When a salesman or shopkeeper places an order, SUTR tracks packing, deducts stock only when cartons leave the godown, applies free-unit schemes automatically, and creates the exact final bill once delivered.
            </p>
            <dl className="chapter-metrics">
              <div>
                <dt>Roles Connected</dt>
                <dd>4 Teams</dd>
              </div>
              <div>
                <dt>Stock Deductions</dt>
                <dd>At Dispatch</dd>
              </div>
              <div>
                <dt>Short Deliveries</dt>
                <dd>Auto-Adjusted</dd>
              </div>
            </dl>
          </article>
        </section>

        {/* Section 3: Voice AI */}
        <section id="voice-ai" className="landing-section" aria-labelledby="voice-heading">
          <article className="chapter-panel gsap-reveal" data-interactive-ui>
            <span className="chapter-index">02. Practical Voice Assistant</span>
            <h2 id="voice-heading" className="chapter-title">
              Speak naturally in Hindi, Hinglish, or English.
            </h2>
            <p className="chapter-body">
              Busy hands in the godown or on a bike should not slow down business. Speak an order, ask for current stock, or report a delivery—SUTR always asks for your confirmation before changing any order or stock count.
            </p>
            <ul className="chapter-list">
              <li>
                <strong>Book an order</strong>
                <span>“10 carton Maggi aur 5 Fortune oil bhej do”</span>
              </li>
              <li>
                <strong>Check stock</strong>
                <span>“Aashirvaad Atta aur Tata Salt kitna bacha hai?”</span>
              </li>
              <li>
                <strong>Record delivery</strong>
                <span>“Sharma General Store ko 8 delivered, 2 damaged”</span>
              </li>
            </ul>
            <div>
              <Link href={isPostgres ? '/sign-in' : '/distributor/voice'} className="landing-btn-secondary">
                <Mic size={15} aria-hidden />
                Try Voice Assistant
              </Link>
            </div>
          </article>
        </section>

        {/* Section 4: Role Hub */}
        <section id="workspaces" className="landing-section" aria-labelledby="roles-heading">
          <div className="landing-hub gsap-reveal" data-interactive-ui>
            <div className="landing-hub-head">
              <div>
                <span className="chapter-index">03. Choose Your Workspace</span>
                <h2 id="roles-heading" className="chapter-title">
                  {isPostgres ? 'Sign in to your distribution workspace.' : 'Explore SUTR from any role in the chain.'}
                </h2>
              </div>
              <p className="chapter-body" style={{ maxWidth: '44ch' }}>
                {isPostgres
                  ? 'Connected to your local PostgreSQL database. Your account determines your workspace permissions.'
                  : 'Pick any of the four roles below to test live orders, inventory management, voice booking, and delivery recording.'}
              </p>
            </div>

            {isPostgres ? (
              <div className="landing-cta-row">
                <Link className="landing-btn-primary" href="/sign-in">
                  Sign in to SUTR
                  <ArrowRight size={16} aria-hidden />
                </Link>
                <Link className="landing-btn-secondary" href="/sign-up">
                  Create account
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
                          <Icon size={20} strokeWidth={1.7} aria-hidden />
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
              <span>SUTR — One thread, from godown to gali. · {isPostgres ? 'Local PostgreSQL' : 'Interactive Demo · Sample Business Data'}</span>
              <div className="landing-foot-links">
                <Link href="/sign-in">Account Sign In</Link>
                <Link href="/workspace">Workspace Status</Link>
              </div>
            </footer>
          </div>
        </section>
      </main>

      {/* Collapsible Bottom 3D Camera Dock */}
      {enable3D && (
        <div className="cinema-dock-wrap" data-interactive-ui>
          <button
            type="button"
            className="cinema-dock-toggle"
            onClick={() => setDockOpen((v) => !v)}
            aria-expanded={dockOpen}
          >
            {dockOpen ? <ChevronDown size={13} aria-hidden /> : <ChevronUp size={13} aria-hidden />}
            {dockOpen ? 'Hide 3D Views' : 'Show 3D Views'}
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
