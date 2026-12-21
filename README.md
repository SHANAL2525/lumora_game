# LUMORA — The Forgotten Light (Mission 01: A New Beginning)

Standalone Three.js + TypeScript + Vite + Rapier 3D adventure platformer built for **A Plus TV Kids Zone**.

## Quick Commands

```powershell
# Start local development server (default port 5175)
npm run dev -- --host 127.0.0.1 --port 5175

# TypeScript strict check
npm run typecheck

# Production build (relative base "./" — works at "/" or nested "/games/lumora/")
npm run build

# Preview production build
npm run preview
```

## Scenes

- **Default (`/`):** Full **Mission 01: A New Beginning (Parts 01–06)** — Dawn Willowbrook Valley, Woodland Trail, Ancient Lantern Tree, Companion Lumi, Elder Rowan, Interactive Regional Map & Adventure Journal, A Plus TV Branded Lightstone Checkpoints, and Broken River Bridge vista.
- **Dev Prototype (`/?scene=skyway`):** Preserved earlier floating-island *Sunlit Skyway* prototype (Mission 11 dev scene).

## Controls

- **Desktop:** `WASD` / Arrow Keys to move, `Shift` to run, `Space` to jump, `Ctrl` / `C` to crouch/slide, `E` to interact/inspect/talk, `M` to toggle Regional Map & Adventure Journal (once unlocked), click viewport for mouse pointer lock (or drag to orbit), `Esc` for Pause & Settings. All gameplay keys are rebindable in **Settings → Controls**.
- **Mobile & Tablet:** Virtual thumbstick (push outer ring to sprint), right-side touch camera swipe, Jump button, context-sensitive Action button (`INSPECT` / `EXAMINE` / `TALK` / `MAP` / `SAVE`), left-handed mode, size & opacity sliders in **Settings → Mobile**.

## Graphics Presets

- **Auto:** Hardware detection + continuous adaptive scaling with hysteresis.
- **Low:** Lightweight mobile mode (no dynamic shadows, bloom, DOF, or wildlife).
- **Medium:** Soft 1024px shadows, selective bloom, ground mist, balanced foliage, and LOD1 wildlife.
- **High:** Full living fantasy world — Bokeh DOF, selective bloom, drifting mist, atmospheric fog, wind-swept grass, flowers, 2048px shadows, sunbeams, hearth smoke, and all 6 wildlife species.
- **Ultra:** Real-look flagship mode — 1.12× render scale, wide 2048px soft shadows, warm-dawn filmic color grading, sky IBL reflections, bokeh DOF, full volumetric mist, hearth smoke, 8 dawn sunbeams, and maximum flora & wildlife density.

## Documentation

- Full Mission 01 progress, measured profiling & verification report: [docs/lumora/mission01-progress.md](../../docs/lumora/mission01-progress.md)
