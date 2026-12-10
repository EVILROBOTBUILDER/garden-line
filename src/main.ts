// Garden Line - original-code garden-defense arcade homage.
// Every shape, rule and sound is generated here; no external art or audio.

const W = 960
const H = 640
const CELL = 32
const COLS = 30
const FIELD_TOP = 64
const FIELD_ROWS = 16
const FIELD_BOTTOM = FIELD_TOP + FIELD_ROWS * CELL
const PLAYER_Y = 600
const PLAYER_MIN_Y = FIELD_BOTTOM - CELL * 2.5
const PLAYER_MAX_Y = H - 30
const BEST_KEY = 'gardenline-best'
const SCORE_HEAD = 150
const SCORE_BODY = 100
const SCORE_TOADSTOOL = 5
const SCORE_POISON = 40
const SCORE_SPIDER = 200
const SCORE_SCORPION = 400

type Mode = 'title' | 'playing' | 'paused' | 'over'
type Toadstool = { gx: number; gy: number; hp: number; poison: number; flash: number }
type Segment = {
  x: number; y: number; dir: number; vert: number; speed: number
  gid: number; index: number; head: boolean; lastCell: number; chase: number; phase: number
}
type Shot = { x: number; y: number; vy: number }
type Spider = { x: number; y: number; vx: number; vy: number; phase: number; life: number }
type Scorpion = { x: number; y: number; vx: number; phase: number }
type Particle = { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number }
type Firefly = { x: number; y: number; speed: number; phase: number; size: number; color: string }

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id)
  if (!node) throw new Error(`Missing element: ${id}`)
  return node as T
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

const canvas = el<HTMLCanvasElement>('game-canvas')
const maybeCtx = canvas.getContext('2d')
if (!maybeCtx) throw new Error('Canvas 2D unavailable')
const ctx: CanvasRenderingContext2D = maybeCtx
const hud = el<HTMLDivElement>('hud')
const hudScore = el<HTMLSpanElement>('hud-score')
const hudWave = el<HTMLSpanElement>('hud-wave')
const hudBest = el<HTMLSpanElement>('hud-best')
const hudLives = el<HTMLDivElement>('hud-lives')
const titleScreen = el<HTMLElement>('screen-title')
const howScreen = el<HTMLElement>('screen-how')
const overScreen = el<HTMLElement>('screen-over')
const pauseScreen = el<HTMLElement>('screen-pause')
const banner = el<HTMLDivElement>('banner')
const bannerTitle = el<HTMLHeadingElement>('banner-title')
const bannerSub = el<HTMLParagraphElement>('banner-sub')
const finalScore = el<HTMLSpanElement>('final-score')
const finalWave = el<HTMLSpanElement>('final-wave')
const finalBest = el<HTMLSpanElement>('final-best')
const touchFire = el<HTMLButtonElement>('touch-fire')
const touchHint = el<HTMLDivElement>('touch-hint')
const muteButton = el<HTMLButtonElement>('btn-mute')

const isCoarse = window.matchMedia('(pointer: coarse)').matches

class Synth {
  private context: AudioContext | null = null
  private master: GainNode | null = null
  private noise: AudioBuffer | null = null
  muted = false

  unlock(): void {
    if (!this.context) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return
      this.context = new Ctor()
      this.master = this.context.createGain()
      this.master.gain.value = this.muted ? 0 : 0.3
      this.master.connect(this.context.destination)
      const buffer = this.context.createBuffer(1, Math.floor(this.context.sampleRate * 0.4), this.context.sampleRate)
      const data = buffer.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
      this.noise = buffer
    }
    if (this.context.state === 'suspended') void this.context.resume()
  }

  setMuted(value: boolean): void {
    this.muted = value
    if (this.master && this.context) {
      this.master.gain.setTargetAtTime(value ? 0 : 0.3, this.context.currentTime, 0.02)
    }
    muteButton.textContent = value ? 'X' : '\u266A'
  }

  private tone(from: number, to: number, duration: number, type: OscillatorType, volume: number): void {
    const ac = this.context
    if (!ac || !this.master || this.muted) return
    const osc = ac.createOscillator()
    const gain = ac.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(from, ac.currentTime)
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), ac.currentTime + duration)
    gain.gain.setValueAtTime(volume, ac.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + duration)
    osc.connect(gain).connect(this.master)
    osc.start()
    osc.stop(ac.currentTime + duration + 0.01)
  }

  shoot(): void {
    this.tone(920, 260, 0.09, 'square', 0.08)
  }

  munch(): void {
    const ac = this.context
    if (!ac || !this.master || !this.noise || this.muted) return
    const src = ac.createBufferSource()
    const filter = ac.createBiquadFilter()
    const gain = ac.createGain()
    src.buffer = this.noise
    filter.type = 'bandpass'
    filter.frequency.setValueAtTime(760, ac.currentTime)
    filter.frequency.exponentialRampToValueAtTime(180, ac.currentTime + 0.14)
    gain.gain.setValueAtTime(0.16, ac.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.14)
    src.connect(filter).connect(gain).connect(this.master)
    src.start()
    src.stop(ac.currentTime + 0.16)
  }

  hit(): void {
    this.tone(260, 80, 0.11, 'triangle', 0.16)
  }

  bonus(): void {
    this.tone(520, 980, 0.13, 'square', 0.1)
    window.setTimeout(() => this.tone(780, 1300, 0.12, 'square', 0.08), 85)
  }

  death(): void {
    const ac = this.context
    if (!ac || !this.master || this.muted) return
    this.tone(320, 42, 0.55, 'sawtooth', 0.22)
  }
}

const synth = new Synth()

function loadBest(): number {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0
  } catch {
    return 0
  }
}

function saveBest(value: number): void {
  try {
    localStorage.setItem(BEST_KEY, String(value))
  } catch {
    // Private browsing: the score still works for this session.
  }
}

function makeFireflies(): Firefly[] {
  const list: Firefly[] = []
  for (let i = 0; i < 46; i++) {
    list.push({
      x: Math.random() * W,
      y: FIELD_TOP + Math.random() * (FIELD_BOTTOM - FIELD_TOP),
      speed: 0.4 + Math.random() * 1.3,
      phase: Math.random() * Math.PI * 2,
      size: Math.random() > 0.88 ? 2.4 : 1.3,
      color: Math.random() > 0.7 ? '#ffcf72' : '#b9f56c',
    })
  }
  return list
}

const game = {
  mode: 'title' as Mode,
  score: 0,
  best: loadBest(),
  wave: 1,
  lives: 3,
  playerX: W / 2,
  playerY: PLAYER_Y,
  targetX: W / 2,
  targetY: PLAYER_Y,
  keys: { left: false, right: false, up: false, down: false, fire: false },
  fireHeld: false,
  touchFiring: false,
  dragId: -1,
  cooldown: 0,
  invuln: 0,
  segments: [] as Segment[],
  toadstools: [] as Toadstool[],
  shots: [] as Shot[],
  spiders: [] as Spider[],
  scorpion: null as Scorpion | null,
  particles: [] as Particle[],
  fireflies: makeFireflies(),
  nextGid: 1,
  waveDelay: 0,
  spiderTimer: 6,
  scorpionTimer: 15,
  bannerTimer: 0,
  time: 0,
  shake: 0,
}

function resizeCanvas(): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = Math.round(W * dpr)
  canvas.height = Math.round(H * dpr)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.imageSmoothingEnabled = true
}
resizeCanvas()
window.addEventListener('resize', resizeCanvas)

function updateHud(): void {
  hudScore.textContent = String(game.score).padStart(6, '0')
  hudWave.textContent = String(game.wave)
  hudBest.textContent = String(game.best).padStart(6, '0')
  hudLives.textContent = game.lives > 0 ? '\u2665'.repeat(game.lives) : '--'
}

function showScreen(name: Mode | 'how'): void {
  titleScreen.classList.toggle('hidden', name !== 'title')
  howScreen.classList.toggle('hidden', name !== 'how')
  overScreen.classList.toggle('hidden', name !== 'over')
  pauseScreen.classList.toggle('hidden', name !== 'paused')
  hud.classList.toggle('hidden', name === 'title' || name === 'how')
  const inGame = name === 'playing' || name === 'paused'
  touchFire.classList.toggle('hidden', !inGame || !isCoarse)
  touchHint.classList.toggle('hidden', !inGame || !isCoarse)
}

function setBanner(title: string, sub: string, seconds: number): void {
  bannerTitle.textContent = title
  bannerSub.textContent = sub
  banner.classList.remove('hidden')
  game.bannerTimer = seconds
}

function addScore(points: number): void {
  game.score += points
  if (game.score > game.best) {
    game.best = game.score
    saveBest(game.best)
  }
  updateHud()
}

function burst(x: number, y: number, color: string, count: number, power = 1): void {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2
    const speed = (35 + Math.random() * 160) * power
    game.particles.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 0.3 + Math.random() * 0.4,
      max: 0.7,
      color,
      size: 1 + Math.random() * 2.6,
    })
  }
}

function findToadstool(gx: number, gy: number): Toadstool | undefined {
  return game.toadstools.find((t) => t.gx === gx && t.gy === gy)
}

function cellOf(x: number, y: number): { gx: number; gy: number } {
  return {
    gx: clamp(Math.floor(x / CELL), 0, COLS - 1),
    gy: clamp(Math.floor((y - FIELD_TOP) / CELL), 0, FIELD_ROWS - 1),
  }
}

function toadstoolX(gx: number): number {
  return gx * CELL + CELL / 2
}

function toadstoolY(gy: number): number {
  return FIELD_TOP + gy * CELL + CELL / 2
}

function seedToadstools(): void {
  const target = Math.min(96, 48 + game.wave * 5)
  let guard = 0
  while (game.toadstools.length < target && guard++ < 1200) {
    const gx = 1 + Math.floor(Math.random() * (COLS - 2))
    const gy = 1 + Math.floor(Math.random() * (FIELD_ROWS - 3))
    if (findToadstool(gx, gy)) continue
    game.toadstools.push({ gx, gy, hp: 4, poison: 0, flash: 0 })
  }
}

function spawnWave(): void {
  game.segments = []
  const worms = Math.min(2 + game.wave, 7)
  const length = 8 + Math.min(5, game.wave)
  const speed = 72 + game.wave * 9
  for (let i = 0; i < worms; i++) {
    const gid = game.nextGid++
    const dir = i % 2 === 0 ? 1 : -1
    const span = 120 + ((i * 137) % (W - 320))
    const headX = dir === 1 ? span : W - span
    const rowY = FIELD_TOP + CELL * (1 + (i % 3)) + CELL / 2
    const wormSpeed = speed * (0.92 + (i % 4) * 0.045)
    for (let j = 0; j < length; j++) {
      game.segments.push({
        x: clamp(headX - dir * j * 22, 22, W - 22),
        y: rowY,
        dir,
        vert: 0,
        speed: wormSpeed,
        gid,
        index: j,
        head: j === 0,
        lastCell: -1,
        chase: 0,
        phase: Math.random() * Math.PI * 2,
      })
    }
  }
}

function startGame(): void {
  synth.unlock()
  game.mode = 'playing'
  game.score = 0
  game.wave = 1
  game.lives = 3
  game.playerX = W / 2
  game.playerY = PLAYER_Y
  game.targetX = W / 2
  game.targetY = PLAYER_Y
  game.cooldown = 0
  game.invuln = 0
  game.shots = []
  game.spiders = []
  game.scorpion = null
  game.particles = []
  game.toadstools = []
  game.spiderTimer = 6
  game.scorpionTimer = 15
  game.waveDelay = 0
  game.shake = 0
  seedToadstools()
  spawnWave()
  updateHud()
  showScreen('playing')
  setBanner('WAVE 1', 'DEFEND THE BOTTOM LINE', 1.6)
}

function endGame(): void {
  game.mode = 'over'
  finalScore.textContent = String(game.score).padStart(6, '0')
  finalWave.textContent = String(game.wave)
  finalBest.textContent = String(game.best).padStart(6, '0')
  showScreen('over')
}

function togglePause(): void {
  if (game.mode === 'playing') {
    game.mode = 'paused'
    showScreen('paused')
  } else if (game.mode === 'paused') {
    game.mode = 'playing'
    showScreen('playing')
  }
}

function toggleMute(): void {
  synth.unlock()
  synth.setMuted(!synth.muted)
}

function loseLife(): void {
  if (game.invuln > 0 || game.mode !== 'playing') return
  game.lives--
  game.invuln = 1.8
  game.shake = 0.45
  synth.death()
  burst(game.playerX, game.playerY, '#ff819e', 30, 1.5)
  updateHud()
  game.shots = []
  game.spiders = []
  game.scorpion = null
  if (game.lives <= 0) {
    endGame()
    return
  }
  for (const seg of game.segments) {
    seg.y = Math.min(seg.y, FIELD_TOP + CELL * 3)
    seg.chase = 0
    seg.lastCell = -1
  }
  setBanner('LIFE LOST', `${game.lives} LEFT`, 1.1)
}

function killSegment(index: number): void {
  const seg = game.segments[index]
  if (!seg) return
  const cell = cellOf(seg.x, seg.y)
  addScore(seg.head ? SCORE_HEAD : SCORE_BODY)
  burst(seg.x, seg.y, seg.head ? '#ffcf72' : '#b9f56c', seg.head ? 20 : 13)
  synth.hit()
  if (!findToadstool(cell.gx, cell.gy)) {
    game.toadstools.push({ gx: cell.gx, gy: cell.gy, hp: 4, poison: 0, flash: 0.25 })
  }
  const oldGid = seg.gid
  const oldIndex = seg.index
  game.segments.splice(index, 1)
  let newGid = 0
  for (const other of game.segments) {
    if (other.gid === oldGid && other.index > oldIndex) {
      if (newGid === 0) newGid = game.nextGid++
      other.gid = newGid
      other.index -= oldIndex + 1
      other.head = other.index === 0
      other.lastCell = -1
      other.chase = 0.5
    }
  }
}

function updatePlayer(dt: number): void {
  let dx = 0
  let dy = 0
  if (game.keys.left) dx--
  if (game.keys.right) dx++
  if (game.keys.up) dy--
  if (game.keys.down) dy++
  if (dx !== 0 || dy !== 0) {
    const len = Math.hypot(dx, dy)
    game.playerX += (dx / len) * 300 * dt
    game.playerY += (dy / len) * 220 * dt
    game.targetX = game.playerX
    game.targetY = game.playerY
  } else {
    const ease = Math.min(1, dt * 14)
    game.playerX += (game.targetX - game.playerX) * ease
    game.playerY += (game.targetY - game.playerY) * ease
  }
  game.playerX = clamp(game.playerX, 24, W - 24)
  game.playerY = clamp(game.playerY, PLAYER_MIN_Y, PLAYER_MAX_Y)
  if (game.invuln > 0) game.invuln -= dt
  game.cooldown -= dt
  if ((game.fireHeld || game.touchFiring || game.keys.fire) && game.cooldown <= 0) {
    game.shots.push({ x: game.playerX, y: game.playerY - 23, vy: -580 })
    game.cooldown = 0.15
    synth.shoot()
  }
}

function updateSegments(dt: number): void {
  for (const seg of game.segments) {
    if (seg.chase > 0) {
      seg.chase -= dt
      seg.vert = -1
      const toPlayer = game.playerX - seg.x
      seg.dir = toPlayer > 10 ? 1 : toPlayer < -10 ? -1 : seg.dir || 1
    }
    const speed = seg.speed * (1 + (game.wave - 1) * 0.015)
    seg.x += seg.dir * speed * dt
    seg.y += seg.vert * speed * dt
    seg.phase += dt * 8

    if (seg.x < 18) {
      seg.x = 18
      seg.dir = 1
      if (seg.vert === 0) seg.vert = 1
      seg.lastCell = -1
    } else if (seg.x > W - 18) {
      seg.x = W - 18
      seg.dir = -1
      if (seg.vert === 0) seg.vert = 1
      seg.lastCell = -1
    }
    if (seg.y > FIELD_BOTTOM - 10) {
      seg.y = FIELD_BOTTOM - 10
      seg.dir = game.playerX > seg.x ? 1 : -1
      seg.vert = -1
      seg.chase = 1.4
      seg.lastCell = -1
    } else if (seg.y < FIELD_TOP + 10) {
      seg.y = FIELD_TOP + 10
      seg.vert = 1
      seg.dir = -seg.dir || 1
      seg.lastCell = -1
    }

    const cell = cellOf(seg.x, seg.y)
    const key = cell.gy * COLS + cell.gx
    if (key !== seg.lastCell) {
      seg.lastCell = key
      const toadstool = findToadstool(cell.gx, cell.gy)
      if (toadstool && toadstool.hp > 0) {
        toadstool.flash = 0.14
        if (toadstool.poison > 0) {
          seg.dir = 0
          seg.vert = 1
          seg.chase = 0
        } else {
          seg.vert = seg.vert === 0 ? 1 : 0
          seg.dir = -(seg.dir || 1)
        }
      }
    }

    if (game.invuln <= 0 && Math.hypot(seg.x - game.playerX, seg.y - game.playerY) < 22) {
      loseLife()
      if (game.mode !== 'playing') return
    }
  }
}

function updateShots(dt: number): void {
  for (let si = game.shots.length - 1; si >= 0; si--) {
    const shot = game.shots[si]
    shot.y += shot.vy * dt
    let done = shot.y < FIELD_TOP - 20

    for (let i = game.segments.length - 1; i >= 0; i--) {
      const seg = game.segments[i]
      if (Math.hypot(seg.x - shot.x, seg.y - shot.y) < 17) {
        killSegment(i)
        done = true
        break
      }
    }
    if (done) {
      game.shots.splice(si, 1)
      continue
    }

    for (let i = game.toadstools.length - 1; i >= 0; i--) {
      const t = game.toadstools[i]
      if (Math.abs(toadstoolX(t.gx) - shot.x) < 15 && Math.abs(toadstoolY(t.gy) - shot.y) < 16) {
        t.hp--
        t.flash = 0.18
        synth.munch()
        burst(shot.x, shot.y, t.poison > 0 ? '#c79bff' : '#ff9db2', 6, 0.55)
        if (t.hp <= 0) {
          addScore(t.poison > 0 ? SCORE_POISON : SCORE_TOADSTOOL)
          burst(toadstoolX(t.gx), toadstoolY(t.gy), t.poison > 0 ? '#c79bff' : '#ff6f8f', 16)
          game.toadstools.splice(i, 1)
        }
        done = true
        break
      }
    }
    if (done) {
      game.shots.splice(si, 1)
      continue
    }

    for (let i = game.spiders.length - 1; i >= 0; i--) {
      const spider = game.spiders[i]
      if (Math.hypot(spider.x - shot.x, spider.y - shot.y) < 19) {
        addScore(SCORE_SPIDER)
        synth.bonus()
        burst(spider.x, spider.y, '#ffcf72', 22, 1.2)
        game.spiders.splice(i, 1)
        done = true
        break
      }
    }
    if (done) {
      game.shots.splice(si, 1)
      continue
    }

    const scorpion = game.scorpion
    if (scorpion && Math.hypot(scorpion.x - shot.x, scorpion.y - shot.y) < 20) {
      addScore(SCORE_SCORPION)
      synth.bonus()
      burst(scorpion.x, scorpion.y, '#d9a3ff', 26, 1.3)
      game.scorpion = null
      game.scorpionTimer = 16 + Math.random() * 8
      game.shots.splice(si, 1)
    }
  }
}

function updateSpiders(dt: number): void {
  game.spiderTimer -= dt
  if (game.spiderTimer <= 0 && game.spiders.length < 2) {
    const fromLeft = Math.random() > 0.5
    game.spiders.push({
      x: fromLeft ? -30 : W + 30,
      y: FIELD_BOTTOM - 60 - Math.random() * 60,
      vx: (fromLeft ? 1 : -1) * (125 + game.wave * 13),
      vy: (Math.random() > 0.5 ? 1 : -1) * 90,
      phase: Math.random() * Math.PI * 2,
      life: 11,
    })
    game.spiderTimer = Math.max(3.4, 7.5 - game.wave * 0.35) + Math.random() * 3
  }
  for (let i = game.spiders.length - 1; i >= 0; i--) {
    const spider = game.spiders[i]
    spider.x += spider.vx * dt
    spider.y += spider.vy * dt
    spider.phase += dt * 9
    spider.life -= dt
    if (spider.y < FIELD_BOTTOM - CELL * 3) {
      spider.y = FIELD_BOTTOM - CELL * 3
      spider.vy = Math.abs(spider.vy)
    } else if (spider.y > FIELD_BOTTOM - 8) {
      spider.y = FIELD_BOTTOM - 8
      spider.vy = -Math.abs(spider.vy)
    }
    if (game.invuln <= 0 && Math.hypot(spider.x - game.playerX, spider.y - game.playerY) < 24) {
      loseLife()
      if (game.mode !== 'playing') return
    }
    if (spider.life <= 0 || spider.x < -60 || spider.x > W + 60) game.spiders.splice(i, 1)
  }
}

function updateScorpion(dt: number): void {
  game.scorpionTimer -= dt
  if (game.scorpionTimer <= 0 && !game.scorpion) {
    const fromLeft = Math.random() > 0.5
    game.scorpion = {
      x: fromLeft ? -40 : W + 40,
      y: FIELD_TOP + CELL * (2 + Math.floor(Math.random() * 4)) + CELL / 2,
      vx: (fromLeft ? 1 : -1) * (105 + game.wave * 7),
      phase: 0,
    }
    game.scorpionTimer = 17 + Math.random() * 9
  }
  const scorpion = game.scorpion
  if (!scorpion) return
  scorpion.x += scorpion.vx * dt
  scorpion.phase += dt * 10
  for (const t of game.toadstools) {
    if (t.hp > 0 && Math.abs(toadstoolX(t.gx) - scorpion.x) < 22 && Math.abs(toadstoolY(t.gy) - scorpion.y) < 18) {
      if (t.poison <= 0) burst(toadstoolX(t.gx), toadstoolY(t.gy), '#c79bff', 5, 0.4)
      t.poison = 9
    }
  }
  if (scorpion.x < -70 || scorpion.x > W + 70) game.scorpion = null
}

function update(dt: number): void {
  updatePlayer(dt)
  updateSegments(dt)
  if (game.mode !== 'playing') return
  updateShots(dt)
  updateSpiders(dt)
  updateScorpion(dt)

  for (let i = game.toadstools.length - 1; i >= 0; i--) {
    const t = game.toadstools[i]
    if (t.flash > 0) t.flash -= dt
    if (t.poison > 0) t.poison -= dt
  }
  for (let i = game.particles.length - 1; i >= 0; i--) {
    const p = game.particles[i]
    p.x += p.vx * dt
    p.y += p.vy * dt
    p.vy += 90 * dt
    p.life -= dt
    if (p.life <= 0) game.particles.splice(i, 1)
  }
  if (game.shake > 0) game.shake -= dt
  if (game.bannerTimer > 0) {
    game.bannerTimer -= dt
    if (game.bannerTimer <= 0) banner.classList.add('hidden')
  }

  if (game.segments.length === 0) {
    game.waveDelay += dt
    if (game.waveDelay > 1.7) {
      game.wave++
      seedToadstools()
      spawnWave()
      setBanner(`WAVE ${game.wave}`, 'THE PATCH GROWS DENSER', 1.5)
      game.waveDelay = 0
    }
  } else {
    game.waveDelay = 0
  }
}

function roundRect(x: number, y: number, width: number, height: number, radius: number): void {
  const r = Math.min(radius, width / 2, height / 2)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + width, y, x + width, y + height, r)
  ctx.arcTo(x + width, y + height, x, y + height, r)
  ctx.arcTo(x, y + height, x, y, r)
  ctx.arcTo(x, y, x + width, y, r)
  ctx.closePath()
}

function drawBackground(): void {
  const gradient = ctx.createLinearGradient(0, 0, 0, H)
  gradient.addColorStop(0, '#071b16')
  gradient.addColorStop(0.55, '#0a241c')
  gradient.addColorStop(1, '#04110c')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, W, H)

  ctx.save()
  ctx.strokeStyle = 'rgba(150, 240, 175, 0.065)'
  ctx.lineWidth = 1
  for (let x = 0; x <= W; x += CELL) {
    ctx.beginPath()
    ctx.moveTo(x + 0.5, FIELD_TOP)
    ctx.lineTo(x + 0.5, FIELD_BOTTOM)
    ctx.stroke()
  }
  for (let y = FIELD_TOP; y <= FIELD_BOTTOM; y += CELL) {
    ctx.beginPath()
    ctx.moveTo(0, y + 0.5)
    ctx.lineTo(W, y + 0.5)
    ctx.stroke()
  }
  ctx.strokeStyle = 'rgba(185, 245, 108, 0.28)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(0, FIELD_TOP)
  ctx.lineTo(W, FIELD_TOP)
  ctx.stroke()

  const playerGlow = ctx.createLinearGradient(0, FIELD_BOTTOM - 8, 0, H)
  playerGlow.addColorStop(0, 'rgba(111, 232, 194, 0.02)')
  playerGlow.addColorStop(1, 'rgba(111, 232, 194, 0.16)')
  ctx.fillStyle = playerGlow
  ctx.fillRect(0, FIELD_BOTTOM, W, H - FIELD_BOTTOM)
  ctx.strokeStyle = 'rgba(111, 232, 194, 0.42)'
  ctx.beginPath()
  ctx.moveTo(0, H - 18)
  ctx.lineTo(W, H - 18)
  ctx.stroke()

  for (const fly of game.fireflies) {
    const fx = fly.x + Math.sin(game.time * fly.speed + fly.phase) * 12
    const fy = fly.y + Math.cos(game.time * fly.speed * 0.7 + fly.phase) * 8
    ctx.globalAlpha = 0.35 + Math.sin(game.time * 3 + fly.phase) * 0.22
    ctx.fillStyle = fly.color
    ctx.beginPath()
    ctx.arc(fx, fy, fly.size, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()

  ctx.save()
  ctx.strokeStyle = 'rgba(80, 175, 118, 0.14)'
  ctx.lineWidth = 3
  for (const side of [0, W]) {
    ctx.beginPath()
    ctx.moveTo(side, 0)
    ctx.bezierCurveTo(side + (side === 0 ? 40 : -40), 150, side + (side === 0 ? -20 : 20), 330, side, 470)
    ctx.stroke()
  }
  ctx.restore()
}

function drawToadstool(t: Toadstool): void {
  const x = toadstoolX(t.gx)
  const y = toadstoolY(t.gy)
  const poisoned = t.poison > 0
  ctx.save()
  ctx.translate(x, y)
  if (poisoned) {
    ctx.shadowColor = '#c79bff'
    ctx.shadowBlur = 11 + Math.sin(game.time * 6 + t.gx) * 4
  } else if (t.flash > 0) {
    ctx.shadowColor = '#ffffff'
    ctx.shadowBlur = 16
  }
  ctx.fillStyle = poisoned ? '#b9a0c9' : '#eadfc4'
  roundRect(-4, -1, 8, 12, 3)
  ctx.fill()

  const capColor = poisoned ? '#9b5bd6' : t.hp === 4 ? '#ff6f8f' : t.hp === 3 ? '#f7859a' : t.hp === 2 ? '#dc7897' : '#a96482'
  ctx.fillStyle = capColor
  ctx.beginPath()
  ctx.moveTo(-13, 2)
  ctx.quadraticCurveTo(-12, -13, 0, -13)
  ctx.quadraticCurveTo(12, -13, 13, 2)
  ctx.quadraticCurveTo(0, 6, -13, 2)
  ctx.fill()
  ctx.shadowBlur = 0
  ctx.fillStyle = poisoned ? 'rgba(243, 210, 255, 0.92)' : 'rgba(255, 247, 224, 0.92)'
  const spots: Array<[number, number]> = [[-6, -3], [3, -6], [7, -1], [-1, 0]]
  for (let i = 0; i < t.hp; i++) {
    const spot = spots[i]
    ctx.beginPath()
    ctx.arc(spot[0], spot[1], 1.8, 0, Math.PI * 2)
    ctx.fill()
  }
  if (poisoned) {
    ctx.strokeStyle = 'rgba(199, 155, 255, 0.7)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(0, -2, 17 + Math.sin(game.time * 5) * 2, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
}

function drawSegment(seg: Segment): void {
  const bob = Math.sin(seg.phase) * 1.3
  const radius = seg.head ? 12 : 10
  ctx.save()
  ctx.translate(seg.x, seg.y + bob)
  ctx.shadowColor = seg.head ? '#ffe08a' : '#8ee86b'
  ctx.shadowBlur = seg.head ? 14 : 9
  ctx.fillStyle = seg.head ? '#ffd76e' : seg.index % 2 === 0 ? '#a8ef68' : '#84dc72'
  ctx.beginPath()
  ctx.ellipse(0, 0, radius + 1.5, radius, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.shadowBlur = 0
  ctx.strokeStyle = 'rgba(17, 62, 30, 0.65)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(0, 0, radius - 2, 0, Math.PI * 2)
  ctx.stroke()
  if (seg.head) {
    const ex = seg.dir * 4
    ctx.fillStyle = '#10261a'
    ctx.beginPath()
    ctx.arc(ex - 3.2, -3, 1.9, 0, Math.PI * 2)
    ctx.arc(ex + 3.2, -3, 1.9, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#fff0ab'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(-4, -10)
    ctx.lineTo(-8, -15)
    ctx.moveTo(4, -10)
    ctx.lineTo(8, -15)
    ctx.stroke()
  } else {
    ctx.fillStyle = 'rgba(18, 62, 27, 0.55)'
    ctx.beginPath()
    ctx.arc(0, 0, 2.4, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function drawSpider(spider: Spider): void {
  ctx.save()
  ctx.translate(spider.x, spider.y)
  ctx.strokeStyle = '#ff9db2'
  ctx.lineWidth = 2
  for (let i = -1; i <= 1; i++) {
    const swing = Math.sin(spider.phase + i) * 4
    ctx.beginPath()
    ctx.moveTo(i * 4, 0)
    ctx.lineTo(i * 9 - 5, -8 + swing)
    ctx.moveTo(i * 4, 0)
    ctx.lineTo(i * 9 + 5, 8 - swing)
    ctx.stroke()
  }
  ctx.shadowColor = '#ff819e'
  ctx.shadowBlur = 10
  ctx.fillStyle = '#d9567d'
  ctx.beginPath()
  ctx.ellipse(0, 0, 9, 7, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.shadowBlur = 0
  ctx.fillStyle = '#ffe7ec'
  ctx.beginPath()
  ctx.arc(-3, -2, 1.6, 0, Math.PI * 2)
  ctx.arc(3, -2, 1.6, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawScorpion(scorpion: Scorpion): void {
  ctx.save()
  ctx.translate(scorpion.x, scorpion.y)
  ctx.scale(scorpion.vx > 0 ? 1 : -1, 1)
  ctx.shadowColor = '#c79bff'
  ctx.shadowBlur = 13
  ctx.fillStyle = '#b274e6'
  ctx.beginPath()
  ctx.ellipse(0, 0, 16, 8, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.shadowBlur = 0
  ctx.strokeStyle = '#d9b0ff'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(-12, -4)
  ctx.lineTo(-20, -10)
  ctx.moveTo(-12, 4)
  ctx.lineTo(-20, 10)
  ctx.moveTo(12, 0)
  ctx.quadraticCurveTo(26, -8, 20, -18)
  ctx.stroke()
  ctx.fillStyle = '#ffe7a9'
  ctx.beginPath()
  ctx.moveTo(20, -18)
  ctx.lineTo(25, -22)
  ctx.lineTo(23, -15)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

function drawPlayer(): void {
  if (game.invuln > 0 && Math.floor(game.time * 14) % 2 === 0) return
  ctx.save()
  ctx.translate(game.playerX, game.playerY)
  ctx.shadowColor = '#6fe8c2'
  ctx.shadowBlur = 16
  ctx.fillStyle = '#c9ffe4'
  ctx.beginPath()
  ctx.moveTo(0, -21)
  ctx.lineTo(16, 12)
  ctx.lineTo(8, 8)
  ctx.lineTo(0, 14)
  ctx.lineTo(-8, 8)
  ctx.lineTo(-16, 12)
  ctx.closePath()
  ctx.fill()
  ctx.shadowBlur = 0
  ctx.fillStyle = '#2d7d65'
  roundRect(-4, -26, 8, 16, 3)
  ctx.fill()
  ctx.fillStyle = '#ffcf72'
  ctx.beginPath()
  ctx.arc(0, -25, 3, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawWorld(): void {
  drawBackground()
  for (const t of game.toadstools) drawToadstool(t)
  if (game.scorpion) drawScorpion(game.scorpion)
  for (const seg of game.segments) drawSegment(seg)
  for (const spider of game.spiders) drawSpider(spider)

  ctx.save()
  for (const shot of game.shots) {
    ctx.shadowColor = '#ffcf72'
    ctx.shadowBlur = 11
    ctx.fillStyle = '#fff0b0'
    roundRect(shot.x - 2, shot.y - 9, 4, 18, 2)
    ctx.fill()
  }
  ctx.shadowBlur = 0
  for (const p of game.particles) {
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1)
    ctx.fillStyle = p.color
    ctx.beginPath()
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
  drawPlayer()

  ctx.save()
  ctx.globalAlpha = 0.09
  ctx.fillStyle = '#000000'
  for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1)
  ctx.restore()
}

function render(): void {
  ctx.save()
  if (game.shake > 0 && game.mode === 'playing') {
    ctx.translate((Math.random() - 0.5) * game.shake * 16, (Math.random() - 0.5) * game.shake * 16)
  }
  drawWorld()
  ctx.restore()
}

function canvasPoint(event: PointerEvent): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect()
  return {
    x: (event.clientX - rect.left) * W / rect.width,
    y: (event.clientY - rect.top) * H / rect.height,
  }
}

canvas.addEventListener('pointermove', (event) => {
  if (game.mode !== 'playing') return
  if (event.pointerType !== 'mouse' && event.pointerId !== game.dragId) return
  const point = canvasPoint(event)
  game.targetX = clamp(point.x, 24, W - 24)
  game.targetY = clamp(point.y, PLAYER_MIN_Y, PLAYER_MAX_Y)
})

canvas.addEventListener('pointerdown', (event) => {
  synth.unlock()
  if (game.mode !== 'playing') return
  if (event.pointerType !== 'mouse') {
    game.dragId = event.pointerId
    canvas.setPointerCapture(event.pointerId)
  }
  const point = canvasPoint(event)
  game.targetX = clamp(point.x, 24, W - 24)
  game.targetY = clamp(point.y, PLAYER_MIN_Y, PLAYER_MAX_Y)
  game.fireHeld = true
  event.preventDefault()
})

function releasePointer(event: PointerEvent): void {
  if (event.pointerId === game.dragId) game.dragId = -1
  game.fireHeld = false
}
canvas.addEventListener('pointerup', releasePointer)
canvas.addEventListener('pointercancel', releasePointer)
window.addEventListener('pointerup', () => { game.fireHeld = false })

touchFire.addEventListener('pointerdown', (event) => {
  event.preventDefault()
  synth.unlock()
  game.touchFiring = true
})
touchFire.addEventListener('pointerup', () => { game.touchFiring = false })
touchFire.addEventListener('pointercancel', () => { game.touchFiring = false })

window.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase()
  if (key.startsWith('arrow') || key === ' ') event.preventDefault()
  if (key === 'arrowleft' || key === 'a') game.keys.left = true
  if (key === 'arrowright' || key === 'd') game.keys.right = true
  if (key === 'arrowup' || key === 'w') game.keys.up = true
  if (key === 'arrowdown' || key === 's') game.keys.down = true
  if (key === ' ') {
    synth.unlock()
    game.keys.fire = true
  }
  if (key === 'p') togglePause()
  if (key === 'm') toggleMute()
  if (key === 'enter') {
    if (game.mode === 'title' || game.mode === 'over') startGame()
    else if (game.mode === 'paused') togglePause()
  }
})

window.addEventListener('keyup', (event) => {
  const key = event.key.toLowerCase()
  if (key === 'arrowleft' || key === 'a') game.keys.left = false
  if (key === 'arrowright' || key === 'd') game.keys.right = false
  if (key === 'arrowup' || key === 'w') game.keys.up = false
  if (key === 'arrowdown' || key === 's') game.keys.down = false
  if (key === ' ') game.keys.fire = false
})

window.addEventListener('blur', () => {
  game.keys.left = false
  game.keys.right = false
  game.keys.up = false
  game.keys.down = false
  game.keys.fire = false
  game.fireHeld = false
  game.touchFiring = false
})

el<HTMLButtonElement>('btn-play').addEventListener('click', startGame)
el<HTMLButtonElement>('btn-restart').addEventListener('click', startGame)
el<HTMLButtonElement>('btn-how').addEventListener('click', () => { synth.unlock(); showScreen('how') })
el<HTMLButtonElement>('btn-how-back').addEventListener('click', () => showScreen('title'))
el<HTMLButtonElement>('btn-title').addEventListener('click', () => { game.mode = 'title'; showScreen('title') })
el<HTMLButtonElement>('btn-resume').addEventListener('click', togglePause)
el<HTMLButtonElement>('btn-pause').addEventListener('click', togglePause)
muteButton.addEventListener('click', toggleMute)

let lastFrame = performance.now()
function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000))
  lastFrame = now
  game.time += dt
  if (game.mode === 'playing') update(dt)
  render()
  requestAnimationFrame(frame)
}

updateHud()
showScreen('title')
requestAnimationFrame(frame)
