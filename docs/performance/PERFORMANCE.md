# VornRoom Performance Optimization Report

Date: 2026-12-10 (local lab run)
Branch/workspace: `main` / `E:\My Apps\VornRoom` (existing dirty worktree; changes not committed by this agent)

## Measurement honesty
- **Simulated/lab only.** No real low-end phone, old laptop, smart TV, or weak-network field device was available.
- Browser/Lighthouse evidence was collected on this Windows desktop with headless Chrome 152 via local production builds (`vite preview` for baseline, `tsx server.ts` production build for after). Lighthouse used its own simulated throttling (mobile/desktop presets shown below).
- The local DB was not configured (`DATABASE_URL` auth failure), so DB-backed API calls returned 500 during smoke checks. UI fallbacks rendered; this is an environment limitation, not a regression introduced by the perf changes.
- No automated test runner exists in the repo (`npm run lint` = `tsc --noEmit`). Verification = typecheck + production build + route smoke + Lighthouse/traces.

## Baseline (before)
Baseline reference: git `c046988` built in a detached worktree (`C:\Users\DANESHAFZAR\AppData\Local\Temp\vornroom-baseline`, `node_modules` junctioned).

### Bundle (production build)
| Asset | Size | gzip |
|---|---:|---:|
| `index-BpDXyxIv.js` (single app chunk) | 739.30 KB | 215.41 KB |
| `index-FDBJMdQI.css` | 62.70 KB | 11.76 KB |
| `index.html` | 1.78 KB | 0.83 KB |

### Observed landing-page cost (local browser load, `/`)
- 6 requests, ~2729 KB transfer / ~3335 KB decoded.
- JS: 1 file, 213,965 B transfer / 757,056 B decoded.
- Hero image: `src/assets/images/hero_persian_classroom_1796888175272.jpg` 782,314 B.
- Extra PNG payload: `/assets/aistudio/VornRoom_c9b98c82.png` 1,783,774 B.
- Google Fonts CSS requested 5 families (incl. unused Cormorant Garamond).

### Lighthouse (simulated lab, 3 mobile runs + 1 desktop)
| Mode | Perf | FCP | LCP | TBT | CLS | Speed Index | Total bytes |
|---|---:|---:|---:|---:|---:|---:|---:|
| Mobile #1 | 71 | 2.4 s | 16.7 s | 20 ms | 0.003 | 3.2 s | 2974 KiB |
| Mobile #2 | 69 | 3.0 s | 16.7 s | 30 ms | 0.001 | 3.2 s | 2974 KiB |
| Mobile #3 | 65 | 2.7 s | 16.5 s | 250 ms | 0.004 | 3.9 s | 2974 KiB |
| Desktop | 83 | 0.6 s | 3.0 s | 0 ms | 0.012 | 1.1 s | 2839 KiB |

## After (this work)
### Bundle (production build)
| Asset | Size | gzip | Notes |
|---|---:|---:|---|
| `index-UXvNrzTv.js` | 446.07 KB | 137.57 KB | main app shell/public pages |
| `LiveRoom-DzzhtCCD.js` | 131.37 KB | 34.68 KB | lazy route chunk |
| `OrganizerDashboard-BD6UTmpA.js` | 85.34 KB | 19.35 KB | lazy route chunk |
| `index.esm--3QvDpnJ.js` | 135.15 KB | 38.17 KB | Firebase, lazy-loaded |
| `index.esm-BYAnV_p9.js` | 33.31 KB | 10.84 KB | Firebase, lazy-loaded |
| `index.esm-DNA3SdDI.js` | 0.72 KB | 0.41 KB | Firebase, lazy-loaded |
| `firebase-applet-config-B87d_Dpb.js` | 0.64 KB | 0.38 KB | Firebase, lazy-loaded |
| `index-C7ww6Dlp.css` | 68.19 KB | 12.30 KB | tiered perf CSS + existing styles |
| `index.html` | 4.06 KB | 1.67 KB | perf boot script + hero preload |

### Observed landing-page cost (local browser load, `/`)
- 9 requests, ~280 KB transfer / ~771 KB decoded before deferred Firebase idle-load.
- Initial JS: 5 files, ~187 KB transfer total (main + small Firebase chunks only after deferred auth start). No Firebase/auth iframe requests during the initial ~1.2s window on a fresh public-page load.
- Hero image: `hero_persian_classroom-960.webp` 45 KB (preloaded responsive candidate) / `hero_persian_classroom-1376.webp` 77 KB available.
- Logo: `vorn-logo-256.webp` 7 KB.
- Google Fonts CSS reduced to 4 families (Cormorant Garamond removed; not used by UI).

### Lighthouse (simulated lab, 3 mobile runs + 1 desktop)
| Mode | Perf | FCP | LCP | TBT | CLS | Speed Index | Total bytes |
|---|---:|---:|---:|---:|---:|---:|---:|
| Mobile #1 | 96 | 1.8 s | 2.4 s | 80 ms | 0.004 | 2.4 s | 318 KiB |
| Mobile #2 | 84 | 1.8 s | 2.4 s | 510 ms | 0.004 | 2.5 s | 318 KiB |
| Mobile #3 | 81 | 1.8 s | 2.4 s | 610 ms | 0.004 | 2.7 s | 318 KiB |
| Desktop | 99 | 0.4 s | 0.6 s | 90 ms | 0.012 | 0.9 s | 299 KiB |

**Reading the numbers:** LCP/bytes/FCP/Speed Index improved materially and consistently. Mobile TBT is volatile because deferred Firebase/Google auth scripts still execute after idle under Lighthouse's simulated 4x CPU slowdown; they are off the critical render path (LCP stayed 2.4s) but still count as main-thread work. Desktop TBT rose slightly (0 -> 90 ms) but remains well within budget. CLS stayed stable.

## Biggest bottlenecks found (evidence-based)
1. **Single 739 KB JS bundle** loaded for every route, including marketing pages (`dist/assets/index-BpDXyxIv.js`).
2. **Hero image 782 KB JPEG + 1.74 MB PNG** loaded on landing; hero had no dimensions/preload/responsive srcset.
3. **Firebase/Auth loaded eagerly** (SDK + Google auth iframe/config requests) even for anonymous public visitors.
4. **Glass/blur/orb effects always on** (`backdrop-filter`, large blurred orbs, continuous animations) with no reduced-motion/tier policy.
5. **No compression/caching policy** in Express static serving (no `compression()`, no immutable hashed-asset cache headers).
6. **LiveRoom performance risks**: continuous mic-meter RAF, repeated whole-chat decrypt on each message, WS-driven full refresh on every signal, fixed camera capture constraints, no bandwidth/RTT quality adaptation.
7. **Dashboard AI search** triggered full tab reload per keystroke (`loadTabData` depended on `aiSearchQuery`).
8. **Public pages fetched plans on every route** regardless of route.

## Changes implemented
### Adaptive performance system
- `src/lib/performance.ts`: central tier model (`ultra/low/balanced/high`), manual modes (`auto/high/balanced/low`), feature detection (reduced motion, save-data, connection type/downlink/RTT, device memory, CPU cores, coarse pointer, viewport, UA mobile/TV, WebGL/software renderer probe, backdrop-filter support), hysteresis + downgrade-only runtime calibration, `data-perf` / `data-reduced-motion` / `data-page-hidden` / `color-scheme` attributes, localStorage persistence, subscriber API.
- `src/main.tsx`: apply perf state before render; start calibration after load.
- `src/components/PerformanceModeSelect.tsx`: native `<select>` (keyboard/remote friendly) with Auto/High/Balanced/Low power labels (fa/en).
- Mounted selector in `PublicLayout` footer, `OrganizerDashboard` sidebar, and `LiveRoom` join card + diagnostics strip.

### HTML/bootstrap
- `index.html`: inline perf boot script (sets provisional tier before paint), responsive hero preload (`imagesrcset` 640/960/1376 webp), non-render-blocking Google Fonts (`media=print` swap; 4 families only), preconnects, 64px favicon + 180px apple-touch icon, theme-color.

### CSS/rendering cost
- `src/index.css`: tiered glass/blur (20px high / 12px balanced / 5px low / none ultra; opaque surfaces on ultra), tiered Tailwind `backdrop-blur*` overrides, cheaper shadows on ultra, softened large blur glows on ultra, orb animation tiers (18s high / 32s balanced / 56s low / static ultra; `will-change` only on high), hidden-tab animation pause, `prefers-reduced-motion` hard stop, smooth-scroll only when motion allowed.

### JS/loading
- `src/App.tsx`: lazy `LiveRoom` and `OrganizerDashboard` route chunks + `Suspense` fallback; `AdaptiveMotion` (`MotionConfig reducedMotion` forced for ultra/reduced-motion users).
- `src/lib/firebase.ts`: Firebase SDK/config loaded on demand; exports `subscribeAuthState`, `getCurrentUser`, `authFetch`, `signInWithGoogle`, `logOut`.
- `src/context/AppContext.tsx`: defers Firebase auth startup on public pages (starts for dashboard/room routes, returning session, first pointer/key/touch, or 4s fallback); `ensureAuth()` for explicit auth actions.
- `src/components/PublicPages.tsx`: plans fetch only on `/pricing`; abort-safe.
- `src/components/OrganizerDashboard.tsx`: AI transcript search debounced (350ms) and isolated from full tab reload via ref.
- Removed unused `VitePWA` import / dead manual-chunk config from `vite.config.ts` (cleanup).

### Media/assets
- Generated responsive webp/jpg variants in `public/assets/images/` (hero 640/960/1376 webp + 1376 jpg; classroom/webinar/whiteboard 480/800/1200 webp + jpg; logo 256 webp/png; favicons). Original large source assets remain untouched.
- `PublicPages.tsx`: `<picture>` + `srcset/sizes` + width/height + eager hero (`fetchPriority="high"`) + lazy/async below-fold images.
- `VornLogoIcon.tsx`: optimized webp/png `<picture>`, explicit dimensions, async decode.

### Server/delivery
- `server.ts`: `compression()` (gzip/br, threshold 1024) for API/HTML/static text assets; static cache policy (`/assets` immutable 1 year, images/fonts/media 30 days, others 1 hour, no `index.html` auto-serve); SPA fallback serves `index.html` with `no-cache`.

### Live room / WebRTC
- `src/components/LiveRoom.tsx`: adaptive camera capture constraints by tier (ultra 480x360@12fps, low 640x360@15, balanced 960x540@24, high 1280x720@30); audio constraints by tier (echo cancellation/AGC on; noise suppression off only on ultra).
- Mic meter throttled to ~10 Hz via `requestAnimationFrame` timestamp gate.
- Incremental chat decrypt cache (`decodedCacheRef`, reset on key/locale change, pruned) to avoid re-decrypting the full message list on every WS update.
- Coalesced WS-triggered room-state refreshes (250ms) to absorb bursts.
- WebRTC quality monitor (5s `getStats`): tracks inbound bitrate, RTT, packet loss; detects active speaker by inbound `audioLevel`; applies adaptive sender video bitrate cap (tier-based, degrades on loss>5%/RTT>400ms, recovers slowly after healthy samples; min 150kbps) via `RTCRtpSender.setParameters`.
- Diagnostics strip shows network bitrate/RTT/loss and exposes performance mode selector.
- Existing cleanup retained: peer connection close/remove on leave, WS reconnect timer cleanup, preview track stop.

## Regression/smoke checks (performed)
- `npx tsc --noEmit`: pass.
- `npm run build`: pass.
- Local production smoke (browser): `/`, `/classes`, `/webinars`, `/pricing`, `/help`, `/about`, `/dashboard`, `/room/demo-session`, `/nope` all rendered; correct RTL (`dir=rtl`, `lang=fa`) and dark mode; no broken images; no console errors except expected DB-unavailable 500s for `/api/public/plans` and `/api/rooms/demo-session/info` in the no-DB local environment.
- Performance mode selector: present in footer, switches mode, persists to localStorage, reapplies on reload, and changes orb animation duration as expected (`low` => 56s). `data-perf` attribute updates.
- Route split verified by network: landing does not load `LiveRoom`/`OrganizerDashboard` chunks; dashboard route loads dashboard chunk; room route loads `LiveRoom` chunk.

## Not fully validated / limitations
- **No real low-end hardware, smart TV, or weak-network field test.** Smart-TV support is addressed by conservative heuristics (UA/UAData, coarse pointer, no-hover, low memory), native controls, and ultra/low profiles; it was not physically validated.
- **No real multi-user WebRTC call validation.** Bitrate adaptation/getStats logic is implemented and typechecked but not exercised against live peers in this run.
- **No authenticated DB-backed end-to-end flow** (login, create class, billing, org settings) because local DB credentials were unavailable.
- **No automated tests** exist; lint script is typecheck-only.
- **Bundle size**: main chunk is still 446 KB (137 KB gzip) because the public marketing pages remain in the main graph; moving them to lazy routes would reduce initial JS further but increases route-transition complexity. Firebase is now deferred but still large when loaded.
- **Unused legacy assets** still exist under `src/assets/` (Vite plugin copies them into dist). They are no longer referenced by the app; removing/culling copy behavior can be done as a safe follow-up after confirming no external references.
- **Service worker/offline** not added (would require careful cache invalidation for authenticated SaaS behavior).
- **INP/field metrics** not measured; TBT used only as a lab proxy.

## Performance budgets (proposed)
- Marketing/public first load (mobile simulated): LCP <= 2.5s, CLS <= 0.1, TBT <= 200ms lab proxy, critical JS <= 180 KB gzip before interaction.
- Authenticated dashboard route: initial route chunk <= 40 KB gzip, no LiveRoom/WebRTC code.
- Live room route: room chunk <= 60 KB gzip; media tracks adapt to tier; no more than 1 stats sampler interval per 5s per room.
- Global: no backdrop-filter on ultra/low-power modes; no continuous decorative animation on hidden tabs or reduced-motion.

## Recommended next steps
1. Run real-device checks (Android low-end Chrome, older Windows laptop, Samsung/LG TV browser) and capture WebRTC stats from 2-6 participant calls.
2. Add real-user monitoring (web-vitals) for LCP/INP/CLS and room join/start/render timings.
3. Consider lazy-loading public route pages (not just dashboard/room) and splitting below-fold landing sections.
4. Add a small automated smoke suite (Playwright) for routes/auth modal/locale/theme/perf mode.
5. Move static media to a CDN/object storage with long cache + immutable names; keep `public/assets/images` as fallback.
6. Evaluate SFU/relay architecture for larger classes (current P2P full mesh scales poorly by design).
7. Prune/correct `vite.config.ts` asset-copy plugin so unused legacy `src/assets` binaries are not shipped.
