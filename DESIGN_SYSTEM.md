# Design system — "Maison Emerald"

SUTR means *thread*. The identity is a single gold thread running through a deep-emerald, ivory-and-stone world: heritage luxury in the materials, contemporary editorial in the typography, and one carefully used piece of interactive 3D.

## 1. Direction review

Three directions were prototyped on paper against what a busy distributor, a shopkeeper on a phone, and a delivery partner on the road actually need.

| Direction | Idea | Strengths | Weaknesses for this product |
| --- | --- | --- | --- |
| A. **Ledger & Gold** | Warm paper, thin gold rules, everything light | Calm, very readable tables | Feels like accounting software; no signature moment; voice has no home |
| B. **Midnight Atelier** | Dark-first, glowing accents | Dramatic, great for voice | Poor for long tables and bright shops/outdoors; tiring for daily ops; reads as "AI dashboard" |
| C. **Maison Emerald** (chosen) | Light ivory workspace, midnight-forest rail and a few dark "stages", champagne-gold thread, editorial serif headings | Operational pages stay light and legible; dark is reserved for brand moments (sidebar, flow strip, voice stage, call-outs); distinctive without neon or heavy gradients | Needs discipline: dark surfaces must stay rare |

C was applied to all four roles through the same shell and components. Only content and the primary actions differ per role.

## 2. Colour

Exact values live in `styles/tokens.css`. Every text/background pair below was measured (WCAG 2.x contrast).

| Token | Hex | Role |
| --- | --- | --- |
| `--emerald-900` | `#0a2a23` | Midnight forest — dark surfaces |
| `--emerald-800` | `#0f4a3d` | Deep emerald — primary action |
| `--ivory-100` / `--ivory-50` | `#faf6ec` / `#fffdf8` | Canvas / paper (cards) |
| `--stone-200…700` | `#e8e1d1 … #4b5148` | Rules, borders, muted text |
| `--charcoal` | `#1c2421` | Soft-charcoal body text |
| `--gold-300 / 400` | `#d6bd86` / `#c8a96a` | Champagne gold on dark surfaces |
| `--gold-700` | `#7a5f26` | Gold text on light (italic emphasis) |
| `--sage-200 / 600` | `#dfe7dc` / `#4f6b58` | Muted sage fills / text |
| `--rose` | `#c0584a` | **Only** the live-microphone indicator and errors |

Measured contrast: charcoal on ivory 14.7:1 · muted stone on ivory 5.7:1 · ivory on emerald-800 9.4:1 · gold-700 on ivory 5.6:1 · gold-300 on midnight 8.4:1 · muted-on-dark on midnight 7.8:1 · status text on tint (good 6.6, warn 5.5, bad 5.9, info 6.4, neutral 6.6). All ≥ 4.5:1.

Rules: no neon, no rainbow gradients. Gradients are limited to soft radial glows on the dark surfaces. Dark surfaces are used for the sidebar, the distributor pipeline strip, call-outs, toasts, the voice stage and the landing page — never for tables or forms.

## 3. Typography

* **Display — Instrument Serif** (regular + italic). Page titles, panel titles, KPI figures and the wordmark. Italic gold is the single emphasis device (“Good afternoon, *Rajesh.*”).
* **Interface — Instrument Sans.** Labels, body, buttons, tables.
* **Numerals.** Money and quantities use `.num`: tabular + lining figures so rupee columns align. Large KPI and total figures switch to the serif for an editorial feel. Indian digit grouping (`₹12,48,000`, lakh/crore compaction) comes from `lib/format.ts`.
* Fonts are self-hosted at build time by `next/font` (no runtime Google request, no layout shift).
* Scale: eyebrow 11px caps +0.14em · body 15px/1.5 · table 14px · panel title 24px · display `clamp(34px, 4.4vw, 54px)` at line-height 1.04.

## 4. Motion language

One easing (`cubic-bezier(.22,1,.36,1)`), three durations (160 / 260 / 420 ms). Defined in `lib/motion.ts`; library is `motion` (Framer Motion) loaded through `LazyMotion` + `domAnimation` with `strict` so only `m.*` components are used.

| Surface | Behaviour |
| --- | --- |
| Page change | `app/[role]/template.tsx` — 8px rise + fade, 300ms |
| Cards / metrics | Staggered fade-up (45–60ms), hover lift 2px |
| Sidebar | Active pill slides via a CSS transform measured from the active link; mobile menu is a left drawer |
| Dropdowns | Role switcher and notifications scale/fade from the trigger |
| Dialogs & drawers | Scrim fade, panel rise (modal) or slide (drawer); focus trap, Escape, focus restore |
| Tabs | Sliding indicator (transform + width only) |
| Status changes | Badge crossfades when an order's status changes |
| Numbers | `AnimatedNumber` counts to new values over 600ms (writes to the DOM, no re-render per frame) |
| Cart | Lines expand/collapse; mobile cart bar slides up |
| Order journey | 2D tracker: connector fills, active step breathes, packing and "on the road" icons have small gestures |
| Loading | Shimmer skeletons shown until session state has been read |
| Toasts | Slide-fade, auto-dismiss, `aria-live` |
| Cursor | Optional gold halo (fine pointers only), grows over interactive elements |
| Magnetic hover | Only on the voice mic button and the two "Talk to Sutr" call-outs |

Limits: nothing loops except (a) the pipeline connectors **only where orders are waiting**, (b) the order orb, (c) the live recording indicator, (d) the 40s rotation of empty-state rings. Nothing delays a business action. `prefers-reduced-motion`: `MotionConfig reducedMotion="user"` plus a global CSS override collapse animation to instant, the cursor halo is removed and the 3D orb is replaced by the static artwork.

## 5. 3D and heavy graphics

Three.js is used in **exactly one place**: the voice orb (`components/voice/VoiceOrbScene.tsx`).

* It conveys state, not decoration: idle (calm breathing), listening (displacement follows the **real microphone level** from an `AnalyserNode`), processing (rotating bands), speaking (soft pulse). The gold ring and the red "microphone on" dot appear only while the browser reports that recording actually started.
* It is a separate chunk (`next/dynamic`, `ssr: false`; ≈190 KB gzip of three + react-three-fiber), requested only on the voice page.
* It is skipped — and a CSS/SVG orb with the same states is shown instead — when: reduced motion is on, WebGL is unavailable, the device reports ≤2 cores / ≤2 GB memory, or Save-Data is on. The CSS orb is also what shows while the chunk loads.
* Rendering pauses when the orb is off-screen or the tab is hidden; `powerPreference: low-power`, DPR capped at 1.6.

**Considered and rejected:** a WebGL "distribution network" for the distributor dashboard. The same information (orders waiting at each stage) reads faster as the SVG/CSS pipeline strip in `DistributionFlow.tsx`, costs no WebGL context, and is accessible as a real ordered list with live counts. Order/packing/dispatch/delivery progress is likewise 2D CSS in `OrderProgress.tsx`.

## 6. Brand and components

* **Logo** (`ui/Logo.tsx`): emerald tile, single gold thread forming an "s", drawn once on mount; wordmark in the display serif with a spaced "Distribution OS" sub-line.
* **Icons:** `lucide-react`, 1.5–1.8px strokes, one size per context.
* **Empty states:** one ornamental medallion (dashed gold-grey ring, gold arc, role-relevant icon) used everywhere, with a title, one sentence and an action.
* **Notifications:** derived from real state (new orders, ready-to-assign, payments to verify, low stock, deliveries). Toasts are dark with a gold check.
* **Forms:** inline error text tied with `aria-describedby`, whole-rupee inputs, 46px fields, 44px steppers.
* **Tables:** sticky-feeling headers in small caps, right-aligned tabular figures; below 720px every table turns into stacked cards with `data-label` captions, so shopkeepers never scroll sideways.
* **Mobile:** bottom tab bar per role with a raised voice button in the centre, floating cart bar, bottom-sheet dialogs.
* **Focus:** two-ring focus style (emerald outline + soft gold halo; gold on dark surfaces). Skip link on every page.

## 7. Files

`styles/tokens.css` · `base.css` · `shell.css` · `ui.css` · `pages.css` · `voice.css` · `landing.css` · `lib/motion.ts` · `components/ui/*` · `components/voice/*`.
