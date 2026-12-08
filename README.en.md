# Floratype

[English](./README.en.md) | [简体中文](./README.md)

> Type to grow a living pixel poppy garden from every letter.

<p align="center">
  <img src="./assets/floratype-preview.gif" alt="Floratype preview" width="480" />
</p>

<p align="center">
  🌸 <a href="https://sakuraihanabi.github.io/Floratype/">Try Floratype Live</a>
</p>

**Floratype** is an interactive typography and generative pixel-art garden built for the web. As you type, letters sprout connected stems, leaves, and swaying poppies. Prune stems with spaces, summon butterflies with a click, plant new blooms anywhere, or switch to Poster mode to compose and export looping 1080 × 1080 artworks.

---

## Features

### 1. Type Mode
- **Generative Letter Gardening**: Every typed letter sprouts botanical stems and poppy buds (up to 16 characters to keep compositions clean and focused), with signature blooms anchoring word starts and delicate tendrils trailing at word ends.
- **Cursor Navigation & Mid-Text Editing**: Move the caret with `←`, `→`, `Home`, and `End` to insert characters, split words with spaces, or wither specific letters with `Backspace` and `Delete`—releasing drifting pixel petals as blooms fade.
- **Idle Phrase Rotation & Ambient Breeze**: When idle, the garden cycles through curated short phrases automatically; toggle gentle ambient wind noise alongside keystroke chimes from the top-right bar or Settings.
- **Canvas Interactions**:
  - **Space Cuts**: Pressing space separates words and clips the trailing stem into a loose bloom.
  - **Click for Butterfly**: Single-click or tap the canvas to release a fluttering pixel butterfly.
  - **Double-Click to Plant**: Double-click anywhere on the garden to plant an extra poppy directly at that spot.
  - **Enter Clears**: Press `Enter` (or mobile return) to clear the garden and start fresh.
- **Typography & Palettes**:
  - **3 Pixel Font Styles**: `Playfair` (Classic serif), `Hi-Bit` (Shaded serif), and `Retro` (16-bit bitmap).
  - **10 Curated Palettes**: Ember, Night, Soft, Field, Dusk, Clay, Linen, Butter, Blush, and Mono.
- **Instant Export**: Download crisp raster **PNG** or pixel-accurate **SVG** vector artwork.

### 2. Poster Mode
- **Square Poster Studio (1:1)**: Compose multi-word phrases, regrow variations on demand, and preview live changes across fonts and palettes.
- **7 Motion Presets**: Breathe, Grow & wither, Typed, Gust, Reach, Scatter, and Visitor.
- **Looping Exports (1080 × 1080 · 30 fps)**:
  - **MP4 / WebM looping video** (depending on browser codec support)
  - **PNG frame sequence (`.zip`)**

### 3. Bilingual & Responsive
- **Bilingual UI**: Switch seamlessly between `EN` and `中文` from the top-right bar.
- **Responsive Across Devices**: Tailored layouts for desktop, tablet, mobile portrait, mobile landscape, and active mobile virtual keyboards.

---

## Controls

| Action | Desktop | Touch |
| --- | --- | --- |
| Type letters | Grow stems & poppies | Tap canvas to type |
| `←` / `→` / `Home` / `End` | Move caret & edit mid-text | — |
| `Space` | Split words & prune branch | Space cuts |
| `Backspace` / `Delete` | Wither letters before/at caret | `⌫` withers |
| `Enter` | Clear the garden | Return clears |
| Single click / tap | Release a pixel butterfly | Tap for butterfly |
| Double click / tap | Plant a poppy at cursor | Double-tap to plant |

---

## Local Development

Requires **Node.js 18+**:

```bash
# 1. Install dependencies
npm install

# 2. Start the dev server (http://localhost:3000)
npm run dev

# 3. Type-check
npm run lint

# 4. Build for production
npm run build
```

---

## Tech Stack

- **React 19** + **TypeScript**
- **Vite** + **Tailwind CSS**
- **HTML5 Canvas** (custom pixel-buffer rasterizer, three-tone cel shading, live garden topology reconciliation, and RLE-compressed SVG exporter)
