export interface MaintenancePageOptions {
  /** Free text shown as "Back by …". The pill is left out when it is empty. */
  until?: string
}

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char])
}

/**
 * The maintenance page's colours are the app's tokens from `src/app/globals.css` (`:root` for
 * light, `.dark` for dark), copied here because the page is served without the app's CSS. The
 * theme follows the system, as the app's `defaultTheme="system"` does.
 */
const STYLES = `
:root {
  color-scheme: light dark;
  --background: oklch(1 0 0);
  --foreground: oklch(0.141 0.005 285.823);
  --muted: oklch(0.967 0.001 286.375);
  --muted-foreground: oklch(0.552 0.016 285.938);
  --primary: oklch(0.21 0.006 285.885);
  --primary-foreground: oklch(0.985 0 0);
  --brand: oklch(0.623 0.214 259.815);
  --highlight: oklch(0.852 0.199 91.936);
  --border: oklch(0.92 0.004 286.32);
  --ring: oklch(0.705 0.015 286.067);
}
@media (prefers-color-scheme: dark) {
  :root {
    --background: oklch(0.141 0.005 285.823);
    --foreground: oklch(0.985 0 0);
    --muted: oklch(0.274 0.006 286.033);
    --muted-foreground: oklch(0.705 0.015 286.067);
    --primary: oklch(0.92 0.004 286.32);
    --primary-foreground: oklch(0.21 0.006 285.885);
    --brand: oklch(0.707 0.165 254.624);
    --highlight: oklch(0.852 0.199 91.936);
    --border: oklch(1 0 0 / 10%);
    --ring: oklch(0.552 0.016 285.938);
  }
}
*, *::before, *::after { box-sizing: border-box; border: 0 solid var(--border); }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--background); color: var(--foreground); }
::selection { background: color-mix(in oklab, var(--brand) 30%, transparent); }
.page {
  min-height: 100vh;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  padding: 32px clamp(20px, 4vw, 48px);
  font-family: 'DM Sans', system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
}
.header { display: flex; align-items: center; }
.wordmark { font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
.main { flex: 1; display: flex; align-items: center; justify-content: center; padding: 40px 0; }
.column {
  width: 100%;
  max-width: 560px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 28px;
  text-align: center;
}
.fan { display: block; width: 260px; height: 217px; max-width: 100%; }
.fan .brand { fill: var(--brand); }
.fan .highlight { fill: var(--highlight); }
.fan .face { fill: var(--foreground); }
.fan .ink { fill: var(--background); }
.fan .outline { stroke: var(--background); }
.fan .outline-soft { stroke: color-mix(in oklab, var(--background) 30%, transparent); }
.heading { display: flex; flex-direction: column; align-items: center; gap: 12px; }
.eyebrow { margin: 0; font-size: 14px; font-weight: 500; color: var(--muted-foreground); }
.title {
  margin: 0;
  font-size: 44px;
  line-height: 1.1;
  font-weight: 700;
  letter-spacing: -0.03em;
  text-wrap: balance;
}
.description {
  margin: 0;
  max-width: 460px;
  font-size: 17px;
  line-height: 1.6;
  color: var(--muted-foreground);
}
.eta {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  max-width: 100%;
  padding: 8px 20px 8px 8px;
  border-radius: 999px;
  background: color-mix(in oklab, var(--muted) 40%, transparent);
  text-align: left;
}
.eta-icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: color-mix(in oklab, var(--highlight) 15%, transparent);
  color: var(--highlight);
}
.eta-text { font-size: 15px; color: var(--muted-foreground); }
.eta-time { font-weight: 600; color: var(--foreground); }
.icon {
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 40px;
  padding: 0 16px;
  border-radius: 999px;
  background: var(--primary);
  color: var(--primary-foreground);
  box-shadow: 0 1px 2px 0 rgb(0 0 0 / 0.05);
  font-size: 14px;
  line-height: 20px;
  font-weight: 500;
  white-space: nowrap;
  text-decoration: none;
  outline: none;
  transition: all 150ms cubic-bezier(0.4, 0, 0.2, 1);
}
.button:hover { background: color-mix(in oklab, var(--primary) 90%, transparent); }
.button:focus-visible {
  box-shadow: 0 0 0 3px color-mix(in oklab, var(--ring) 50%, transparent);
}
@media (max-width: 639.98px) {
  .column { gap: 24px; }
  .fan { width: 200px; height: 167px; }
  .heading { gap: 10px; }
  .eyebrow { font-size: 13px; }
  .title { font-size: 28px; line-height: 1.15; letter-spacing: -0.025em; }
  .description { font-size: 16px; }
  .button { width: 100%; }
}
`

/** The design's sparkle: four points joined by concave curves, centred on (cx, cy). */
function sparkle(cx: number, cy: number, r: number) {
  return `M${cx} ${cy - r} Q${cx} ${cy} ${cx + r} ${cy} Q${cx} ${cy} ${cx} ${cy + r} Q${cx} ${cy} ${cx - r} ${cy} Q${cx} ${cy} ${cx} ${cy - r} Z`
}

function cardBack(angle: number) {
  return `<g transform="rotate(${angle} 120 190)"><rect class="brand outline" x="82" y="40" width="76" height="108" rx="10" stroke-width="4"/><rect class="outline-soft" x="92" y="50" width="56" height="88" rx="5" fill="none" stroke-width="2"/></g>`
}

/** The fan of playing cards from the maintenance design, coloured with the token values above. */
const CARD_FAN = `<svg class="fan" viewBox="0 0 240 200" width="260" height="217" aria-hidden="true">
${cardBack(-20)}
${cardBack(20)}
<rect class="face outline" x="82" y="36" width="76" height="108" rx="10" stroke-width="4"/>
<path class="highlight" d="${sparkle(120, 90, 24)}"/>
<path class="ink" d="${sparkle(96, 52, 6)} ${sparkle(144, 128, 6)}"/>
<g class="highlight"><path d="${sparkle(34, 70, 10)}"/><path d="${sparkle(208, 50, 10)}"/><circle cx="210" cy="120" r="3"/><circle cx="28" cy="130" r="3"/></g>
</svg>`

const CLOCK_ICON = `<svg class="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`

/** Lucide's `RotateCw`. */
const RELOAD_ICON = `<svg class="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/></svg>`

function renderEta(until: string) {
  return `<div class="eta"><span class="eta-icon">${CLOCK_ICON}</span><span class="eta-text">Back by <span class="eta-time">${escapeHtml(until)}</span></span></div>`
}

/**
 * The page served by the proxy, with status 503, while maintenance mode is on. It is a complete
 * HTML document with inline styles, so it renders while the database, auth and the root layout
 * may be down. "Check again" links to the current URL (`href=""`), which reloads it.
 */
export function renderMaintenancePage({ until }: MaintenancePageOptions = {}): string {
  const eta = until?.trim() ? renderEta(until.trim()) : ''

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Down for maintenance — Huxtrix</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600;9..40,700&amp;display=swap">
<style>${STYLES}</style>
</head>
<body>
<div class="page">
<header class="header"><span class="wordmark">Huxtrix</span></header>
<main class="main">
<div class="column">
${CARD_FAN}
<div class="heading">
<p class="eyebrow">Scheduled maintenance</p>
<h1 class="title">Rehearsing a new trick</h1>
<p class="description">Huxtrix is down for a short tune-up. Thanks for your patience, we'll be back soon.</p>
</div>
${eta}
<a class="button" href="">${RELOAD_ICON}Check again</a>
</div>
</main>
</div>
</body>
</html>
`
}
