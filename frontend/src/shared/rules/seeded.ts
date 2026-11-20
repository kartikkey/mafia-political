/** Seeded spawn schedules for Jumla Catcher / Mic Sambhalo. MUST match schedule() in backend/game/puzzles.py. */
export interface SpawnItem {
  id: string
  tMs: number
  /** Horizontal position, 0–100 %. */
  x: number
  label: string
  good: boolean
}

export interface SpawnConfig {
  count: number
  start: number
  interval: number
  fallMs: number
  goodChance: number
  good: string[]
  bad: string[]
  prefix: string
}

export const JUMLA_CONFIG: SpawnConfig = { count: 26, start: 400, interval: 650, fallMs: 2600, goodChance: 0.7, good: ['Free Wi-Fi', 'Free Bijli', 'Free Laptops'], bad: ['Broken Promise', 'Scam'], prefix: 'j' }
export const MIC_CONFIG: SpawnConfig = { count: 18, start: 300, interval: 700, fallMs: 3200, goodChance: 0.65, good: ['Mic'], bad: ['Chappal', 'Tomato'], prefix: 'm' }

export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function spawnSchedule(seed: number, cfg: SpawnConfig): SpawnItem[] {
  const rnd = mulberry32(seed)
  return Array.from({ length: cfg.count }, (_, i) => {
    const x = Math.round(8 + rnd() * 84)
    const good = rnd() < cfg.goodChance
    const pool = good ? cfg.good : cfg.bad
    const label = pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))]
    return { id: `${cfg.prefix}${i}`, tMs: cfg.start + i * cfg.interval, x, label, good }
  })
}
