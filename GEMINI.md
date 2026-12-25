---
description: Cluely-dominant (80%) + Wispr Flow-accented (20%) macOS UI rules
globs: ["**/*.tsx", "**/*.jsx", "**/*.css"]
alwaysApply: true
---

# Design System: Cluely x Wispr Flow

## Visual Balance (80% Cluely / 20% Wispr Flow)
- **Structure & Surfaces (Cluely):** Pure white canvas (`#FFFFFF`), off-white Bento containers (`#F8F9FA`) with `1px solid #E4E4E7` hairline borders, translucent floating HUDs (`backdrop-blur-md`), and solid near-black (`#09090B`) pill buttons.
- **Tactile Accents & Motion (Wispr Flow):** Soft, generous corner radii (`rounded-2xl` to `rounded-3xl`), gentle spring micro-animations on hover, live audio waveform bars, and a restrained deep forest-green accent (`#034F46`) or emerald pulse (`#10B981`) strictly for active voice/recording indicators and secondary highlights.

## Anti-Slop Prohibitions
- NO purple/blue gradients, NO dark-mode glassmorphism, NO glowing drop shadows.
- NO generic Lucide icons inside feature cards. Replace icons with interactive-looking UI micro-widgets (floating command bars, macOS keycaps, live audio wave pills).
- NO arbitrary Tailwind values (e.g., `w-[347px]`). Stick to standard Tailwind spacing scales.

## Typography
- Primary UI Font: `Inter` or `Geist Sans` with tight tracking (`tracking-tight`, `-0.03em`) on headings.
- Optional Editorial Touch (Wispr accent): Use a clean serif (`Instrument Serif` or `Newsreader`) *only* for 1–2 italicized emphasis words inside hero subheadlines or pull quotes.
- Key Metrics: `text-4xl md:text-5xl font-bold tracking-tight text-[#09090B]`.
