# VornRoom — Performance Audit (Phase 1)

Date: 2026-12-10
Scope: `src/`, `index.html`, `server.ts`, `vite.config.ts`, `public/`.
Method: source inspection, dependency graph review, asset inspection, production build
measurement (see "Baseline measurements" at the end). No field (CrUX) data was available,
so all numbers are lab measurements and must be labelled as such.

## Architecture in one paragraph

Single-page React 19 app served by an Express 4 server (`server.ts`). In production the
server serves `dist/` (Vite output) and the API. Routing is a hand-rolled history-API
router in `AppContext` (`window.history.pushState` + `popstate`). All four product areas
(public pages, auth modal, organizer dashboard, live room) are imported statically by
`App.tsx`, so one JS graph is shipped to every route. Live media is a peer-to-peer
WebRTC mesh signalled over a `ws` gateway. This audit keeps that architecture; the work
is about removing unnecessary work per device and per route.

## Findings, ordered by measured/inferred impact

### F1 — Every route ships the entire application (critical)

`src/App.tsx` statically imports `LiveRoom` (≈175 KB source), `OrganizerDashboard`
(≈138 KB), `PublicPages` (≈79 KB), `WhiteboardCanvas` (≈48 KB, via LiveRoom), plus
`firebase/auth`. A visitor on the landing page downloads and parses the video
conferencing engine, the 8-tab dashboard and the whiteboard before the hero can paint.

Consequences: high TBT/INP on low-end CPUs, high parse/compile cost on smart TVs, and
unnecessary network transfer on slow connections.

### F2 — A 1.7 MB PNG is used as a 36 px logo and as the favicon (critical)

`public/assets/aistudio/VornRoom_c9b98c82.png` is 2048×2048, **1.78 MB**, referenced by
`VornLogoIcon` (rendered at 28–96 px) and by `index.html` as `icon` /
`apple-touch-icon`. It is rendered in the header of every page and inside the live room.
On a 3G connection this single asset dominates LCP.

`public/assets/aistudio/VornRoom_779e074f.png` (1.72 MB) is unused.

### F3 — Four full-resolution JPEGs with no responsive delivery (critical)

| File | Pixels | Bytes |
|---|---|---|
| `about_team_studio_…jpg` | 1376×768 | 903 KB |
| `hero_persian_classroom_…jpg` (LCP) | 1376×768 | 764 KB |
| `usecase_online_class_…jpg` | 1200×896 | 761 KB |
| `usecase_webinar_stage_…jpg` | 1200×896 | 663 KB |

≈3.0 MB of photography. They are referenced by absolute URL (`/src/assets/images/...`)
and copied verbatim by a custom Vite plugin, i.e. they bypass hashing, compression and
`srcset`. No `width`/`height` attributes → layout shift while decoding. Below-the-fold
images are not lazy-loaded.

### F4 — Glass + moving ambient background = continuous full-page re-blur (critical)

`src/index.css` defines `.fv-glass` with `backdrop-filter: blur(22px) saturate(165%)`;
it is used **193 times** across components, including large cards and panels.
`PublicLayout` renders three fixed, full-viewport, `blur(120–130px)` orbs, each with an
infinite 18–24 s `translate3d` animation and `will-change: transform`.

While the orbs move, every `backdrop-filter` surface above them has to re-sample and
re-blur its backdrop on every frame. That is the classic pattern that makes laptops
spin up fans on an idle page and makes TV browsers drop frames. The same pattern is
duplicated in `LiveRoom`, `OrganizerDashboard`, `AuthAndOnboarding`, `App` and
`NotFoundPage`.

`will-change: transform` is declared permanently in CSS (not scoped to an active
animation), so the compositor keeps three large textures alive forever.

### F5 — Render-blocking third-party font CSS with five families (high)

`index.html` loads one Google Fonts stylesheet for Vazirmatn (4 weights), Plus Jakarta
Sans (4), JetBrains Mono (3), Pinyon Script and Cormorant Garamond italic (2). That is
two extra DNS/TLS handshakes before first paint and ~14 font files on a cold cache.
Cormorant Garamond is only a fallback for the Pinyon Script wordmark.

### F6 — `firebase/auth` is in the initial graph on every route (high)

`AppContext` statically imports `onAuthStateChanged`, `signInWithGoogle`, `logOut` and
`authFetch` from `src/lib/firebase.ts`. The Firebase Auth SDK is therefore parsed and
executed before the landing page is interactive, although a guest only needs it after
they click sign-in.

### F7 — Per-device visual complexity is identical everywhere (high)

There is no capability detection, no degraded rendering path and no user control.
Everything that is expensive (backdrop blur, animated orbs, large shadows, motion
transitions, remote video tiles) is rendered at full quality on a 2015 smart TV exactly
as on a workstation. The only accommodation is `@media (prefers-reduced-motion)`, which
is a good baseline but not a performance profile.

### F8 — Live room: no capture/render budget (high for the live surface)

- `getUserMedia` is called with `true` (browser-chosen resolution); no resolution,
  frame-rate or bitrate ceiling for weak devices.
- `RemoteVideo` renders **every** joined participant, and the mesh decodes every remote
  stream simultaneously; there is no tile cap, no pagination and no prioritisation.
- A full room-state fetch (`/api/rooms/:id/state`, including all chat, Q&A, polls,
  assets and the complete whiteboard op log) runs on every `participants:changed`,
  `qa:changed`, `polls:changed`, `breakouts:changed` and `assets:changed` event.
- The chat decryption effect re-derives **every** message on every chat change
  (`useEffect` depends on `chatMsgs`), so a 500-message room re-decrypts 500 messages
  when one message arrives.
- The lobby fallback polls the full state every 4 s (only while waiting, acceptable).

### F9 — Asset delivery: no compression, no cache policy (high)

`express.static(distDir)` is served with default settings: no `Cache-Control`, no
immutable caching for hashed bundles, and no gzip/brotli (`compression` is not mounted).
Every deploy-cached JS/CSS file is revalidated on each navigation, and text assets are
sent at full size.

### F10 — API over-fetching (medium)

- `OrganizerDashboard.loadTabData` depends on `aiSearchQuery`, so every keystroke in the
  AI search box fires a full tab request.
- `PublicPages` fetches `/api/public/plans` on mount for every public route, although
  plans are only shown on `/pricing`.
- Dashboard tabs fetch their own data only when selected (good), and requests are
  already parallelised where possible.

### F11 — Smaller issues (low/medium)

- `html { scroll-behavior: smooth }` is global; smooth-scrolling a heavy glass page on a
  weak GPU is expensive and can fight `prefers-reduced-motion` (partially handled).
- Hero image has no `fetchpriority`/decoding hint.
- `WhiteboardCanvas` redraws the full canvas on each draft update (acceptable at this
  size; left as-is after measuring).
- Unused public assets: `VornRoom_779e074f.png` (1.72 MB), a specification PDF and a
  29 KB JPEG.
- `ResizeObserver` in the live room is correctly scoped and disconnected (good).
- Media tracks, peers, timers and object URLs are cleaned up on unmount (good).

## Baseline measurements (lab)

Filled in from the production build before any change. See `PERFORMANCE.md` for the
before/after table. These are **lab** numbers from a local production build; no field
data was available.
