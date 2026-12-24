import { useLayoutEffect, useRef, useState } from 'react'
import { useAtomValue } from 'jotai'
import { skyAtom, moonsAtom, weatherAtom, roomLocaleAtom } from '../../store/game'
import { formatDate, type SkyPhase, type Season } from '../../lib/elanthianTime'
import { MOON_BY_NAME, litPath } from '../../lib/moons'
import { weatherLabel, trendLabel } from '../../lib/weather'
import {
  skyArtLayers,
  skyArtSet,
  fillViewBox,
  paintingBox,
  CORE,
  ART_HORIZON,
  type ArtLight,
  type ArtSet,
  type Box,
} from '../../lib/skyArt'

// Painted backdrops, `<set>-<light>.jpg` (see lib/skyArt.ts). Any painting that's
// missing falls back to the drawn gradient, so the set can grow a file at a time.
const ART = import.meta.glob('../../assets/calendar-art/*.jpg', { eager: true, import: 'default' }) as Record<string, string>
const artUrl = (set: ArtSet, light: ArtLight): string | undefined => ART[`../../assets/calendar-art/${set}-${light}.jpg`]

// Calendar panel: the Elanthian date and time of day, the sun on its arc, and the
// three moons with their real phases and rise/set countdowns. Everything is
// closed-form off the wall clock (skyAtom / moonsAtom, which recompute each tick), so
// it is live and correct from the moment the panel mounts — nothing is polled and
// nothing waits on the game.

// "in 1h 23m" / "in 47m" from a millisecond countdown, for the moon timers.
function inWhen(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000))
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`
}

// Where along its arc a visible moon is (arc 0 = rising east → 1 = setting west),
// as words for the hover tooltip.
function arcWord(arc: number): string {
  if (arc < 0.12) return 'low in the east'
  if (arc > 0.88) return 'low in the west'
  if (arc >= 0.4 && arc <= 0.6) return 'high overhead'
  return arc < 0.5 ? 'climbing in the east' : 'descending in the west'
}

const DAYPART: Record<SkyPhase, string> = { dawn: 'Dawn', day: 'Daytime', dusk: 'Dusk', night: 'Night' }
const SEASON: Record<Season, string> = { winter: 'Winter', spring: 'Spring', summer: 'Summer', autumn: 'Autumn' }

// Vertical sky gradient (top, horizon) keyframes — a warm day, amber twilight,
// deep-indigo night. Rather than snapping between them on a phase change, we
// interpolate by `daylight` (0 = deep night → 1 = full day) so the sky fades
// night → twilight → day (and back) smoothly. `daylight` ramps over a full anlas
// of twilight and the panel recomputes each tick, so the shift plays out gradually.
const SKY_NIGHT: [string, string] = ['#0a0c22', '#1c2048']
const SKY_DAY: [string, string] = ['#3f6fae', '#a9cbe8']
const SKY_DAWN: [string, string] = ['#3a4a86', '#f2a860']
const SKY_DUSK: [string, string] = ['#39346e', '#e88a54']

function lerpHex(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16),
    pb = parseInt(b.slice(1), 16)
  const mix = (sh: number) => Math.round(((pa >> sh) & 255) + (((pb >> sh) & 255) - ((pa >> sh) & 255)) * t)
  return '#' + ((1 << 24) | (mix(16) << 16) | (mix(8) << 8) | mix(0)).toString(16).slice(1)
}

// Continuous gradient stops from the daylight fraction. Twilight is warm — dawn
// or dusk depending on which side of solar noon we're on (morning).
function skyStops(daylight: number, morning: boolean): [string, string] {
  const d = Math.max(0, Math.min(1, daylight))
  const twi = morning ? SKY_DAWN : SKY_DUSK
  if (d <= 0.5) {
    const t = d / 0.5
    return [lerpHex(SKY_NIGHT[0], twi[0], t), lerpHex(SKY_NIGHT[1], twi[1], t)]
  }
  const t = (d - 0.5) / 0.5
  return [lerpHex(twi[0], SKY_DAY[0], t), lerpHex(twi[1], SKY_DAY[1], t)]
}

// A fixed scatter of stars, kept inside the dome (also clipped to it, so any near
// the arc edge are trimmed rather than floating above the horizon dome).
const STARS = [
  [100, 22],
  [80, 30],
  [122, 32],
  [62, 42],
  [140, 44],
  [45, 56],
  [158, 56],
  [100, 50],
  [36, 70],
  [166, 70],
  [116, 64],
  [74, 60],
]

// A fixed scatter of craters (offset from the moon centre, radius), drawn as faint
// dark pits so the disc reads as a moon rather than a plain dot. Kept well inside the
// body radius so none spill past the limb.
const MOON_R = 6.5
const CRATERS: [number, number, number][] = [
  [-2.2, -1.4, 1.3],
  [1.8, -0.4, 0.9],
  [0.2, 2.4, 1.1],
  [-1.1, 1.6, 0.7],
  [2.6, 1.8, 0.6],
]

// Dome geometry (viewBox 0 0 200 104): a near-full-width arc from the east horizon
// over the zenith to the west. Over the plain gradient the horizon is the bottom
// edge (y=98) and the arc a semicircle. The paintings put their land in the lower
// ~40%, so over them the horizon rises to where the hills are and the arc flattens
// into an ellipse that still peaks near the top; anything below that line is
// clipped, so the sun and moons rise and set behind the land.
interface Dome {
  horizon: number
  ry: number
  dome: string
  arc: string
}
function domeAt(horizon: number, zenith: number): Dome {
  const ry = horizon - zenith
  const arc = `M 10,${horizon} A 90,${ry} 0 0 1 190,${horizon}`
  return { horizon, ry, arc, dome: arc + ' Z' }
}
// Zenith offsets from the top of the view: the gradient keeps its original
// semicircle; over a painting the peak sits low enough that the noon sun and its
// glow clear the top. In a tall pop-out the view grows upward, and the arc rises
// with it (the zenith is measured from the view's top, not the core's).
const ZENITH_PLAIN = 8
const ZENITH_ART = 14

export function CalendarPanel() {
  const sky = useAtomValue(skyAtom)
  const moons = useAtomValue(moonsAtom)
  const weather = useAtomValue(weatherAtom)
  const locale = useAtomValue(roomLocaleAtom)

  const morning = sky.dayProgress < 0.5
  const [top, horizon] = skyStops(sky.daylight, morning)

  // Which painting set, remembered across rooms that can't say (a shop in town
  // stays the city). Derived state kept in sync during render, React's pattern for
  // "depends on the previous value".
  const [prevSet, setPrevSet] = useState<ArtSet | null>(null)
  const artSet = skyArtSet(locale, sky.season, prevSet)
  if (artSet !== prevSet) setPrevSet(artSet)
  const layers = skyArtLayers(sky.daylight, morning)
  const urls = layers.map(l => artUrl(artSet, l.light))
  const art = urls.every(Boolean)

  // In a pop-out window the box size comes from the window, not from the width, so
  // the view grows around the core to fill it (fillViewBox) rather than leaving the
  // painting a strip at the top. In the sidebar the height follows the viewBox, so
  // this stays off there: changing the viewBox would change the height and loop.
  const stageRef = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<Box>(CORE)
  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el || !el.closest('.panel-window')) return
    // The window the panel is portalled into, so its own ResizeObserver sees it.
    const RO = (el.ownerDocument.defaultView as (Window & typeof globalThis) | null)?.ResizeObserver ?? ResizeObserver
    const ro = new RO(() => {
      const r = el.getBoundingClientRect()
      setView(fillViewBox(r.width, r.height))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const pic = paintingBox(view)
  const g = art ? domeAt(ART_HORIZON, view.y + ZENITH_ART) : domeAt(98, view.y + ZENITH_PLAIN)

  // The corner labels sit over the sky. Over the gradient their colour flips with it:
  // near-white ink at night, dark ink by day, crossfading through twilight (no
  // shadow: it hurt readability there). The paintings' skies stay deep blue even at
  // noon, where dark ink fails, so over them the labels stay light, with a soft
  // shadow that only matters by day.
  const dl = sky.daylight
  const labelColor = art ? '#ecebff' : lerpHex('#ecebff', '#141a2e', dl)
  const labelStyle = art ? { color: labelColor, textShadow: `0 1px 3px rgba(0,0,0,${(0.55 * dl).toFixed(2)})` } : { color: labelColor }
  const starOpacity = Math.max(0, Math.min(1, 1 - sky.daylight * 1.3))
  // Nudge the moons' colour saturation up a touch — more so by day — so their tint
  // still reads against the bright daytime dome instead of washing out to grey.
  const moonSat = (1.15 + 0.55 * sky.daylight).toFixed(2)
  // A body's position on the arc: 0 = east horizon, 0.5 = zenith, 1 = west horizon.
  const onArc = (p: number): [number, number] => [100 - 90 * Math.cos(Math.PI * p), g.horizon - g.ry * Math.sin(Math.PI * p)]
  const t = sky.dayProgress
  const sunUp = sky.isDay && t >= 0 && t <= 1
  const [sunX, sunY] = onArc(t)

  const trend = trendLabel(weather)

  return (
    <div className="sky-panel">
      <div ref={stageRef} className="sky-stage">
        <svg className="sky-scene" viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} preserveAspectRatio="xMidYMid meet" aria-hidden>
          <defs>
            <linearGradient id="sky-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={top} />
              <stop offset="100%" stopColor={horizon} />
            </linearGradient>
            <radialGradient id="sun-grad" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#fff7e0" />
              <stop offset="55%" stopColor="#ffd66b" />
              <stop offset="100%" stopColor="#f6a740" />
            </radialGradient>
            {/* Spherical shading for the moons — colour-independent overlays laid over
              each moon's tinted body: a lit highlight from the upper-left and a
              terminator shadow falling to the lower-right, so the disc reads round. */}
            <radialGradient id="moon-lit" cx="34%" cy="30%" r="75%">
              <stop offset="0%" stopColor="#fff" stopOpacity=".55" />
              <stop offset="45%" stopColor="#fff" stopOpacity=".1" />
              <stop offset="100%" stopColor="#fff" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="moon-shade" cx="72%" cy="76%" r="82%">
              <stop offset="0%" stopColor="#000" stopOpacity=".5" />
              <stop offset="55%" stopColor="#000" stopOpacity=".14" />
              <stop offset="100%" stopColor="#000" stopOpacity="0" />
            </radialGradient>
            <clipPath id="dome-clip">
              <path d={g.dome} />
            </clipPath>
            {/* Everything above the horizon: a body below it is behind the land. */}
            <clipPath id="sky-above">
              <rect x={view.x} y={view.y} width={view.w} height={g.horizon - view.y} />
            </clipPath>
          </defs>

          {/* The backdrop fills the whole box: the painting(s) for this place, season
            and light, or else the gradient. The arc is just a dashed guide line. */}
          {art ? (
            layers.map(
              (l, i) =>
                l.opacity > 0.005 && (
                  <image
                    key={l.light}
                    href={urls[i]}
                    x={pic.x}
                    y={pic.y}
                    width={pic.w}
                    height={pic.h}
                    preserveAspectRatio="xMidYMid slice"
                    opacity={l.opacity}
                    transform={l.flip ? 'translate(200,0) scale(-1,1)' : undefined}
                  />
                ),
            )
          ) : (
            <rect x={view.x} y={view.y} width={view.w} height={view.h} fill="url(#sky-grad)" />
          )}

          {/* stars (visible at night / twilight), clipped to the dome. The night
            paintings carry their own, so only the gradient needs these. */}
          {!art && starOpacity > 0.02 && (
            <g clipPath="url(#dome-clip)">
              {STARS.map(([x, y], i) => (
                <circle key={i} cx={x} cy={y} r={i % 3 === 0 ? 1.1 : 0.7} fill="#fff" opacity={starOpacity * (0.5 + (i % 4) * 0.16)} />
              ))}
            </g>
          )}

          {/* sun path + horizon */}
          <path d={g.arc} fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="0.8" strokeDasharray="2 3" />
          {!art && <line x1="4" y1="98" x2="196" y2="98" stroke="rgba(255,255,255,.35)" strokeWidth="1" />}

          <g clipPath="url(#sky-above)">
            {/* the sun (only while above the horizon) */}
            {sunUp && (
              <g>
                <circle cx={sunX} cy={sunY} r="13" fill="#ffcf6b" opacity=".28" className="sun-glow" />
                <circle cx={sunX} cy={sunY} r="7" fill="url(#sun-grad)" />
              </g>
            )}

            {/* moons on the same arc — each placed by how far through its "up" span it is
            (arc 0 = rising east → 1 = setting west). Dimmed in full daylight. Drawn as
            a shaded sphere whose LIT fraction is the moon's real phase: a dark body,
            the illuminated limb painted over it, then craters and spherical shading. */}
            {moons
              .filter(m => m.visible)
              .map(m => {
                const meta = MOON_BY_NAME[m.name]
                const [mx, my] = onArc(m.arc)
                return (
                  <g
                    key={m.name}
                    opacity={0.6 + 0.4 * starOpacity}
                    data-tooltip={`${m.name} — ${m.phase.label}, ${arcWord(m.arc)}; sets in ${inWhen(m.msToEvent)}`}
                    className="sky-moon"
                    style={{ filter: `saturate(${moonSat})` }}
                  >
                    <circle cx={mx} cy={my} r={MOON_R * 1.9} fill={meta.glow} opacity={0.15 + 0.35 * m.phase.illum} className="moon-glow" />
                    {/* unlit body, then the lit crescent/gibbous over it */}
                    <circle cx={mx} cy={my} r={MOON_R} fill={meta.color} opacity=".28" />
                    {m.phase.illum > 0.02 && <path d={litPath(mx, my, MOON_R, m.phase.illum, m.phase.waxing)} fill={meta.color} />}
                    {CRATERS.map(([dx, dy, cr], i) => (
                      <circle key={i} cx={mx + dx} cy={my + dy} r={cr} fill="#000" opacity=".12" />
                    ))}
                    <circle cx={mx} cy={my} r={MOON_R} fill="url(#moon-shade)" />
                    <circle cx={mx} cy={my} r={MOON_R} fill="url(#moon-lit)" />
                    <circle cx={mx} cy={my} r={MOON_R} fill="none" stroke="rgba(255,255,255,.22)" strokeWidth="0.4" />
                  </g>
                )
              })}
          </g>
        </svg>
      </div>

      {/* The date, and the weather with its trend when there is one to report. */}
      <div className="sky-date">
        <span className="sky-date-main">{formatDate(sky)}</span>
        <span className="sky-date-sub">Year of the {sky.yearName}</span>
      </div>
      <div className="sky-weather">
        {weatherLabel(weather)}
        {trend && <span className={`sky-trend sky-trend-${weather.trend}`}>{trend}</span>}
      </div>

      {/* Moon phase + rise/set timers — always all three, since positions are computed
          rather than waiting on a witnessed event. */}
      <div className="sky-moons">
        {moons.map(m => {
          const meta = MOON_BY_NAME[m.name]
          return (
            <span key={m.name} className="sky-moon-chip" data-tooltip={`${meta.blurb} Currently ${m.phase.label}.`}>
              <span
                className="sky-moon-dot"
                style={{ background: meta.color, boxShadow: `0 0 5px ${meta.glow}`, opacity: 0.35 + 0.65 * m.phase.illum }}
              />
              {m.name}
              <span className="sky-moon-when">
                {m.visible ? 'sets' : 'rises'} in {inWhen(m.msToEvent)}
              </span>
            </span>
          )
        })}
      </div>

      {/* Time-of-day labels tucked into the dome's empty top corners. Their colour
          flips with the sky (see labelStyle) so they stay readable day and night. */}
      <div className="sky-corner sky-corner-l" style={labelStyle}>
        {DAYPART[sky.phase]}
        <div className="sky-segment">{sky.segment}</div>
      </div>
      <div className="sky-corner sky-corner-r" style={labelStyle}>
        <div>{SEASON[sky.season]}</div>
        <div className="sky-anlas">{sky.anlasName}</div>
      </div>
    </div>
  )
}
