type Point = { x: number; y: number }
type Sample = Point & { tx: number; ty: number }
type PlantKind = 'root' | 'cactus' | 'trunk' | 'branch' | 'vine' | 'seedling'

type Geometry = {
  samples: Sample[]
  cumulative: number[]
  length: number
}

type GrowingPath = Geometry & {
  id: string
  kind: PlantKind
  widthStart: number
  widthEnd: number
  depth: number
  color: string
  parent?: string
  flowDelay: number
  travelSpeed?: number
  phase: number
}

type Leaf = {
  x: number
  y: number
  stemX: number
  stemY: number
  angle: number
  size: number
  birth: number
  phase: number
  cluster: number
  tier: number
  color: number
}

type Succulent = {
  x: number
  y: number
  size: number
  birth: number
  phase: number
  color: number
  variant: number
}

type Blossom = {
  x: number
  y: number
  angle: number
  birth: number
  size: number
  lift: number
  phase: number
  color: string
  accent: string
  shadow: string
}

type Speck = {
  x: number
  y: number
  size: number
  phase: number
  speed: number
}

type PulseState = {
  cycle: number
  cycleTime: number
  lead: boolean
}

const garden = document.querySelector<HTMLCanvasElement>('.circuit-garden')

if (garden && garden.dataset.ready !== 'true') {
  const canvas = garden
  canvas.dataset.ready = 'true'

  const drawingContext = canvas.getContext('2d')
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const previewMature = new URLSearchParams(window.location.search).get('garden-preview') === 'mature'

  if (drawingContext) {
    const context = drawingContext
    const hero = canvas.closest<HTMLElement>('.hero')
    const palette = {
      ink: '#071a10',
      cactusDark: '#123d28',
      cactusMid: '#246744',
      cactusLight: '#52a86f',
      barkDark: '#172d20',
      bark: '#294936',
      barkLight: '#4f755a',
      leafDark: '#173c28',
      leafMid: '#2e6a47',
      leaf: '#4fa872',
      leafLight: '#79d594',
      circuit: '#64cf87',
      circuitDim: '#2e6a4a',
      mint: '#8bf3a8',
      cyan: '#79d6c6',
      ember: '#e8a06b',
      cream: '#dcffe5',
    }

    const leafColors = [palette.leafDark, palette.leafMid, palette.leaf, '#3e8559', '#63bd7e']

    let width = 1
    let height = 1
    let activeTime = 0
    let growthEnd = 0
    let flowPaths: GrowingPath[] = []
    let branches: GrowingPath[] = []
    let settledLayer: HTMLCanvasElement | undefined
    const introDuration = 8600
    let circuitPaths: GrowingPath[] = []
    let botanicalPaths: GrowingPath[] = []
    let leaves: Leaf[] = []
    let blossoms: Blossom[] = []
    let specks: Speck[] = []
    let succulents: Succulent[] = []
    let cactusPaths: GrowingPath[] = []
    let treePaths: GrowingPath[] = []
    let vinePaths: GrowingPath[] = []
    let packetSprites = new Map<string, HTMLCanvasElement>()
    let animationFrame = 0
    let isVisible = true
    let isPageVisible = !document.hidden
    let lastFrame = 0
    let maintenanceEpoch = 0
    const leadEpoch = 2400
    const networkPeriod = 14500
    const waveSpeed = 2.5

    function seededRandom(seed: number) {
      let state = seed >>> 0
      return () => {
        state += 0x6d2b79f5
        let value = state
        value = Math.imul(value ^ (value >>> 15), value | 1)
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296
      }
    }

    function clamp(value: number, min = 0, max = 1) {
      return Math.min(max, Math.max(min, value))
    }

    function lerp(start: number, end: number, amount: number) {
      return start + (end - start) * amount
    }

    function smoothstep(value: number) {
      const t = clamp(value)
      return t * t * (3 - 2 * t)
    }

    function geometryFromPoints(points: Point[]): Geometry {
      const samples: Sample[] = points.map((point, index) => {
        const previous = points[Math.max(0, index - 1)]
        const next = points[Math.min(points.length - 1, index + 1)]
        const distance = Math.hypot(next.x - previous.x, next.y - previous.y) || 1
        return { ...point, tx: (next.x - previous.x) / distance, ty: (next.y - previous.y) / distance }
      })
      const cumulative = [0]
      let length = 0

      for (let index = 1; index < samples.length; index++) {
        length += Math.hypot(samples[index].x - samples[index - 1].x, samples[index].y - samples[index - 1].y)
        cumulative.push(length)
      }

      return { samples, cumulative, length }
    }

    function sampleCubic(start: Point, controlA: Point, controlB: Point, end: Point, count = 22): Geometry {
      const points: Point[] = []
      for (let index = 0; index <= count; index++) {
        const t = index / count
        const inverse = 1 - t
        points.push({
          x: inverse ** 3 * start.x + 3 * inverse ** 2 * t * controlA.x + 3 * inverse * t ** 2 * controlB.x + t ** 3 * end.x,
          y: inverse ** 3 * start.y + 3 * inverse ** 2 * t * controlA.y + 3 * inverse * t ** 2 * controlB.y + t ** 3 * end.y,
        })
      }
      return geometryFromPoints(points)
    }

    function sampleSmoothPath(points: Point[], steps = 10): Geometry {
      if (points.length < 3) return geometryFromPoints(points)
      const samples: Point[] = []
      const expanded = [points[0], ...points, points[points.length - 1]]

      for (let section = 0; section < expanded.length - 3; section++) {
        const p0 = expanded[section]
        const p1 = expanded[section + 1]
        const p2 = expanded[section + 2]
        const p3 = expanded[section + 3]

        for (let step = 0; step < steps; step++) {
          const t = step / steps
          const t2 = t * t
          const t3 = t2 * t
          samples.push({
            x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
            y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
          })
        }
      }
      samples.push(points[points.length - 1])
      return geometryFromPoints(samples)
    }

    function addPath(collection: GrowingPath[], geometry: Geometry, options: Omit<GrowingPath, keyof Geometry>) {
      const path = { ...geometry, ...options }
      collection.push(path)
      return path
    }

    function pointAlong(path: Geometry, distance: number): Sample {
      const bounded = clamp(distance, 0, path.length)
      let low = 1
      let high = path.cumulative.length - 1

      while (low < high) {
        const middle = (low + high) >> 1
        if (path.cumulative[middle] < bounded) low = middle + 1
        else high = middle
      }

      const index = Math.max(1, low)
      const startDistance = path.cumulative[index - 1]
      const segmentLength = path.cumulative[index] - startDistance || 1
      const amount = (bounded - startDistance) / segmentLength
      const start = path.samples[index - 1]
      const end = path.samples[index]
      const tx = lerp(start.tx, end.tx, amount)
      const ty = lerp(start.ty, end.ty, amount)
      const tangentLength = Math.hypot(tx, ty) || 1
      return {
        x: lerp(start.x, end.x, amount),
        y: lerp(start.y, end.y, amount),
        tx: tx / tangentLength,
        ty: ty / tangentLength,
      }
    }

    function nearestDistance(path: Geometry, target: Point) {
      let closestDistance = 0
      let closestSquared = Infinity
      for (let index = 1; index < path.samples.length; index++) {
        const start = path.samples[index - 1]
        const end = path.samples[index]
        const dx = end.x - start.x
        const dy = end.y - start.y
        const segmentSquared = dx * dx + dy * dy || 1
        const amount = clamp(((target.x - start.x) * dx + (target.y - start.y) * dy) / segmentSquared)
        const projectedX = start.x + dx * amount
        const projectedY = start.y + dy * amount
        const squared = (projectedX - target.x) ** 2 + (projectedY - target.y) ** 2
        if (squared < closestSquared) {
          closestSquared = squared
          closestDistance = path.cumulative[index - 1] + Math.sqrt(segmentSquared) * amount
        }
      }
      return closestDistance
    }

    function flowSpeed(kind: PlantKind) {
      const speedScale = clamp(height / 900, 0.75, 1.2)
      return (kind === 'root' ? 0.14 : kind === 'trunk' ? 0.078 : kind === 'cactus' ? 0.061 : kind === 'branch' ? 0.047 : kind === 'seedling' ? 0.05 : 0.04) * speedScale
    }

    function createGlowSprite(color: string) {
      const sprite = document.createElement('canvas')
      sprite.width = 48
      sprite.height = 48
      const spriteContext = sprite.getContext('2d')
      if (!spriteContext) return sprite

      const gradient = spriteContext.createRadialGradient(24, 24, 0, 24, 24, 24)
      gradient.addColorStop(0, '#ffffff')
      gradient.addColorStop(0.08, color)
      gradient.addColorStop(0.28, `${color}bb`)
      gradient.addColorStop(0.62, `${color}35`)
      gradient.addColorStop(1, `${color}00`)
      spriteContext.fillStyle = gradient
      spriteContext.fillRect(0, 0, 48, 48)
      return sprite
    }

    function buildScene() {
      const random = seededRandom(2718)
      const jitter = (amount: number) => (random() - 0.5) * amount
      const p = (x: number, y: number): Point => ({ x: x * width, y: y * height })
      const scale = clamp(Math.min(width, height) / 760, 0.72, 1.28)

      circuitPaths = []
      botanicalPaths = []
      cactusPaths = []
      treePaths = []
      vinePaths = []
      leaves = []
      blossoms = []
      specks = []
      succulents = []

      const rootY = 0.875
      const addCircuit = (id: string, points: Point[], kind: 'root' | 'seedling' = 'root', phase = random()) =>
        addPath(circuitPaths, geometryFromPoints(points), {
          id,
          kind,
          widthStart: kind === 'root' ? 1.5 : 1.15,
          widthEnd: 0.8,
          depth: 0,
          color: palette.circuitDim,
          parent: id === 'root-main' ? undefined : 'root-main',
          flowDelay: 0,
          phase,
        })

      const ground = geometryFromPoints([p(-0.02, rootY), p(0.12, rootY), p(0.12, rootY - 0.025), p(0.36, rootY - 0.025), p(0.36, rootY + 0.012), p(0.64, rootY + 0.012), p(0.64, rootY - 0.018), p(1.02, rootY - 0.018)])
      const low = p(0.48, rootY + 0.012)
      const high = p(0.72, rootY - 0.018)
      const mainPhase = random()
      const rootLow = addCircuit('root-low', [low, p(0.48, rootY + 0.03), p(0.02, rootY + 0.03), p(0.02, 0.925)])
      const rootHigh = addCircuit('root-high', [high, p(0.72, rootY + 0.018), p(0.98, rootY + 0.018), p(0.98, 0.91)])

      const cactusX = 0.101 + jitter(0.006)
      const armSpan = width < 760 ? 0.069 : 0.078
      const cactusTop = 0.235 + jitter(0.025)
      const cactusBase = p(cactusX, rootY)
      const cactusArrival = nearestDistance(ground, cactusBase) / flowSpeed('root') + 120
      const rootMain = addCircuit('root-main', [ground.samples[0], cactusBase], 'root', mainPhase)
      const cactusMain = addPath(botanicalPaths, sampleCubic(cactusBase, p(cactusX - 0.006, 0.7), p(cactusX + 0.014, 0.43), p(cactusX + 0.008, cactusTop), 42), {
        id: 'cactus-main',
        kind: 'cactus',
        widthStart: Math.min(52 * scale, width * 0.081),
        widthEnd: Math.min(36 * scale, width * 0.056),
        depth: 0,
        color: palette.cactusMid,
        parent: rootMain.id,
        flowDelay: cactusArrival,
        phase: random(),
      })
      cactusPaths.push(cactusMain)

      // Start on the parent centerline so the guide, pulse and growing arm meet.
      // Painting the trunk last hides the overlap once the stem thickens.
      const trunkWidthAt = (y: number) => {
        const amount = clamp((rootY - y) / (rootY - cactusTop))
        return lerp(cactusMain.widthStart, cactusMain.widthEnd, amount)
      }

      const cactusLeftY = 0.6
      const cactusLeftTrunkWidth = trunkWidthAt(cactusLeftY)
      const cactusLeftDistance = nearestDistance(cactusMain, p(cactusX, cactusLeftY))
      const cactusLeftStart = pointAlong(cactusMain, cactusLeftDistance)
      const cactusLeftArrival = cactusMain.flowDelay + cactusLeftDistance / flowSpeed('cactus') + 120
      const cactusLeft = addPath(botanicalPaths, sampleSmoothPath([cactusLeftStart, p(cactusX - armSpan * 0.78, cactusLeftY), p(cactusX - armSpan, 0.55), p(cactusX - armSpan, 0.41)], 12), {
        id: 'cactus-left',
        kind: 'cactus',
        widthStart: cactusLeftTrunkWidth * 0.52,
        widthEnd: cactusLeftTrunkWidth * 0.3,
        depth: 1,
        color: palette.cactusMid,
        parent: cactusMain.id,
        flowDelay: cactusLeftArrival,
        phase: random(),
      })
      cactusPaths.push(cactusLeft)

      const cactusRightY = 0.475
      const cactusRightTrunkWidth = trunkWidthAt(cactusRightY)
      const cactusRightDistance = nearestDistance(cactusMain, p(cactusX, cactusRightY))
      const cactusRightStart = pointAlong(cactusMain, cactusRightDistance)
      const cactusRightArrival = cactusMain.flowDelay + cactusRightDistance / flowSpeed('cactus') + 120
      const cactusRight = addPath(botanicalPaths, sampleSmoothPath([cactusRightStart, p(cactusX + armSpan * 0.78, cactusRightY), p(cactusX + armSpan, 0.43), p(cactusX + armSpan, 0.31)], 12), {
        id: 'cactus-right',
        kind: 'cactus',
        widthStart: cactusRightTrunkWidth * 0.5,
        widthEnd: cactusRightTrunkWidth * 0.28,
        depth: 1,
        color: palette.cactusLight,
        parent: cactusMain.id,
        flowDelay: cactusRightArrival,
        phase: random(),
      })
      cactusPaths.push(cactusRight)
      const flowerPalettes = [
        { color: '#f08a8d', accent: '#ffd0b5', shadow: '#8f3f59' },
        { color: '#eeb85f', accent: '#ffe6a6', shadow: '#9a5a32' },
        { color: '#d889b5', accent: '#f8c9dc', shadow: '#783d70' },
      ]
      ;[cactusMain, cactusLeft, cactusRight].forEach((path, index) => {
        const tip = pointAlong(path, path.length)
        const flowerPalette = flowerPalettes[index]
        const flowerSize = (index === 0 ? 15 : 12.8) * scale
        const flowerLift = index === 0 ? 1.1 : Math.max(0.45, (path.widthEnd * 0.5) / flowerSize + 0.04)
        blossoms.push({
          x: tip.x,
          y: tip.y,
          angle: Math.atan2(tip.ty, tip.tx),
          birth: leadEpoch + path.flowDelay + path.length / flowSpeed(path.kind) + 3200 + index * 450,
          size: flowerSize,
          lift: flowerLift,
          phase: random() * Math.PI * 2,
          color: flowerPalette.color,
          accent: flowerPalette.accent,
          shadow: flowerPalette.shadow,
        })
      })

      // The final tree is built from a real tapered recursive branch system.
      const treeX = (width < 760 ? 0.91 : 0.865) + jitter(0.015)
      const treeTop = 0.195 + jitter(0.018)
      const treeRootDistance = nearestDistance(ground, p(treeX, rootY))
      const treeBase = pointAlong(ground, treeRootDistance)
      const treeArrival = treeRootDistance / flowSpeed('root') + 140
      const trunk = addPath(botanicalPaths, sampleCubic(treeBase, p(treeX - 0.018, 0.66), p(treeX + 0.016, 0.39), p(treeX, treeTop), 48), {
        id: 'tree-trunk',
        kind: 'trunk',
        widthStart: 25 * scale,
        widthEnd: 5.2 * scale,
        depth: 0,
        color: palette.bark,
        parent: 'root-right',
        flowDelay: treeArrival,
        phase: random(),
      })
      treePaths.push(trunk)

      let branchId = 0
      const branchLimitX = width * 0.54
      const makeBranch = (start: Point, angle: number, length: number, depth: number, parent: string, cluster: number) => {
        if (depth > 4 || length < 17) return

        const parentPath = treePaths.find((path) => path.id === parent)
        if (!parentPath) return
        const junctionDistance = nearestDistance(parentPath, start)
        const parentAnchor = pointAlong(parentPath, junctionDistance)
        const bend = jitter(0.22)
        const end = { x: start.x + Math.cos(angle) * length, y: start.y + Math.sin(angle) * length }
        // Keep lower shoots clear of the wordmark while allowing the crown to arch over it.
        const leftLimit = end.y > height * 0.32 && end.y < height * 0.65 ? width * (width < 760 ? 0.86 : 0.815) : branchLimitX
        if (end.x < leftLimit || end.x > width * 1.04 || end.y < height * 0.075) return
        const desiredX = Math.cos(angle + bend)
        const desiredY = Math.sin(angle + bend)
        const shoulderX = parentAnchor.tx * 0.66 + desiredX * 0.34
        const shoulderY = parentAnchor.ty * 0.66 + desiredY * 0.34
        const shoulderLength = Math.hypot(shoulderX, shoulderY) || 1
        const controlA = { x: start.x + (shoulderX / shoulderLength) * length * 0.24, y: start.y + (shoulderY / shoulderLength) * length * 0.24 }
        const controlB = { x: end.x - Math.cos(angle - bend * 0.6) * length * 0.28, y: end.y - Math.sin(angle - bend * 0.6) * length * 0.28 }
        const id = `branch-${branchId++}`
        const handoffHold = 125 + depth * 25
        const branchArrival = parentPath.flowDelay + junctionDistance / flowSpeed(parentPath.kind) + handoffHold
        const junctionFraction = junctionDistance / Math.max(1, parentPath.length)
        const parentWidthAtJoin = lerp(parentPath.widthStart, parentPath.widthEnd, junctionFraction)
        const naturalWidthStart = (9.4 - depth * 1.65) * scale
        const widthStart = Math.max(0.38, Math.min(naturalWidthStart, parentWidthAtJoin * 0.7))
        const naturalWidthEnd = (3.2 - depth * 0.48) * scale
        const widthEnd = Math.max(0.3, Math.min(naturalWidthEnd, widthStart * (depth === 0 ? 0.56 : 0.52)))
        const branchPath = addPath(botanicalPaths, sampleCubic(start, controlA, controlB, end, 14 + Math.max(0, 8 - depth * 2)), {
          id,
          kind: 'branch',
          widthStart,
          widthEnd,
          depth,
          color: depth > 2 ? palette.barkLight : palette.bark,
          parent,
          flowDelay: branchArrival,
          phase: random(),
        })
        treePaths.push(branchPath)

        if (depth >= 1) {
          const density = width < 760 ? (depth === 1 ? 2 : 3) : depth === 1 ? 4 : 6
          for (let leafIndex = 0; leafIndex < density; leafIndex++) {
            const distance = branchPath.length * (0.42 + random() * 0.56)
            const anchor = pointAlong(branchPath, distance)
            const side = random() > 0.5 ? 1 : -1
            const spread = 5 + random() * 14
            const leafX = anchor.x - anchor.ty * spread * side + jitter(5)
            const leafY = anchor.y + anchor.tx * spread * side + jitter(5)
            leaves.push({
              x: leafX,
              y: leafY,
              stemX: anchor.x,
              stemY: anchor.y,
              angle: Math.atan2(anchor.ty, anchor.tx) + side * (0.55 + random() * 0.72),
              size: (5.4 + random() * 6.7) * scale,
              birth: leadEpoch + branchPath.flowDelay + distance / flowSpeed(branchPath.kind) + 650 + random() * 1250,
              phase: random() * Math.PI * 2,
              cluster,
              tier: depth >= 3 ? 2 : random() > 0.5 ? 1 : 0,
              color: Math.floor(random() * leafColors.length),
            })
          }
        }

        if (depth < 4) {
          const spread = 0.33 + random() * 0.25
          const childLength = length * (0.62 + random() * 0.09)
          makeBranch(end, angle - spread, childLength, depth + 1, id, cluster)
          makeBranch(end, angle + spread * (0.8 + random() * 0.32), childLength * (0.88 + random() * 0.13), depth + 1, id, cluster)
        }
      }

      const primaryFractions = [0.23, 0.34, 0.45, 0.55, 0.66, 0.75]
      primaryFractions.forEach((fraction, index) => {
        const anchor = pointAlong(trunk, trunk.length * fraction)
        const side = index % 2 === 0 ? -1 : 1
        const angle = -Math.PI / 2 + side * ((width < 760 ? 0.38 : 0.62) + random() * 0.26)
        const length = (0.13 + random() * 0.055) * Math.min(width, height * 1.13) * (index < 2 ? 0.63 : 1)
        makeBranch(anchor, angle, length, 0, trunk.id, index)
      })

      // A few crown shoots close the silhouette and keep the top airy rather than cloud-like.
      const crown = pointAlong(trunk, trunk.length * (width < 760 ? 0.88 : 0.82))
      makeBranch(crown, -2.15, Math.min(width * 0.105, height * 0.135), 1, trunk.id, 7)
      makeBranch(crown, -0.98, Math.min(width * 0.11, height * 0.14), 1, trunk.id, 8)

      // Leaf clusters at twig tips make the mature crown thick, layered, and readable.
      const parents = new Set(treePaths.map((path) => path.parent))
      for (const branch of treePaths.filter((path) => path === trunk || path.depth >= 2 || !parents.has(path.id))) {
        const tip = pointAlong(branch, branch.length)
        const clusterLeaves = width < 760 ? 7 : 9
        for (let index = 0; index < clusterLeaves; index++) {
          const radialAngle = random() * Math.PI * 2
          const radius = (4 + random() * 13) * scale
          leaves.push({
            x: tip.x + Math.cos(radialAngle) * radius,
            y: tip.y + Math.sin(radialAngle) * radius * 0.72,
            stemX: tip.x,
            stemY: tip.y,
            angle: radialAngle + jitter(0.5),
            size: (6.5 + random() * 7.5) * scale,
            birth: leadEpoch + branch.flowDelay + branch.length / flowSpeed(branch.kind) + 650 + random() * 3200,
            phase: random() * Math.PI * 2,
            cluster: branch.depth * 10 + Math.floor(branch.phase * 9),
            tier: random() > 0.6 ? 2 : random() > 0.5 ? 1 : 0,
            color: Math.floor(random() * leafColors.length),
          })
        }
      }

      // Keep the original plant clock independent of the longer underground routes.
      const finalLeadArrival = botanicalPaths.reduce((latest, path) => Math.max(latest, path.flowDelay + path.length / flowSpeed(path.kind)), 0)
      growthEnd = leadEpoch + finalLeadArrival + 10000

      // Feed each plant from its nearest edge. The connecting trace then has time
      // to cross the garden without making the tree wait for it.
      const right = addCircuit('root-right', [ground.samples[ground.samples.length - 1], treeBase], 'root', mainPhase)
      const bridge = addCircuit('root-bridge', [cactusBase, ...ground.samples.slice(1, -1), treeBase], 'root', mainPhase)
      const schedule = (path: GrowingPath, start: number, end: number) => {
        path.flowDelay = start
        path.travelSpeed = path.length / (end - start)
      }
      schedule(right, treeArrival * 0.45, treeArrival)
      schedule(bridge, cactusArrival, introTime(4200))
      schedule(rootLow, introTime(3300), introTime(6100))
      schedule(rootHigh, introTime(5300), introTime(7200))

      const succulentPositions = width < 760 ? [0.22, 0.31, 0.69, 0.78] : [0.33, 0.41, 0.59, 0.67]
      const succulentSizes = [26, 38, 32, 22]
      succulentPositions.forEach((x, index) => {
        const base = p(x, rootY - 0.012)
        const rootDistance = nearestDistance(ground, base)
        const tapStart = pointAlong(ground, rootDistance)
        const feed = addCircuit(`succulent-feed-${index}`, [tapStart, { x: tapStart.x, y: base.y + 8 * scale }, base], 'seedling')
        const start = 1800 + index * 1050
        const end = introTime(start + 350)
        schedule(feed, introTime(start), end)
        succulents.push({
          x: base.x,
          y: base.y,
          size: succulentSizes[index] * scale,
          birth: leadEpoch + end,
          phase: random() * Math.PI * 2,
          color: index % 3,
          variant: index,
        })
      })
      leaves.sort((a, b) => a.tier - b.tier || a.birth - b.birth)

      for (let index = 0; index < Math.max(18, Math.round(width / 36)); index++) {
        specks.push({ x: random() * width, y: height * (0.08 + random() * 0.76), size: 0.6 + random() * 1.2, phase: random() * Math.PI * 2, speed: 0.00016 + random() * 0.00028 })
      }

      packetSprites = new Map([
        [palette.mint, createGlowSprite(palette.mint)],
        [palette.cyan, createGlowSprite(palette.cyan)],
        [palette.ember, createGlowSprite(palette.ember)],
      ])

      flowPaths = [...circuitPaths, ...botanicalPaths]
      branches = treePaths.filter((path) => path.kind === 'branch').sort((a, b) => a.depth - b.depth)
      maintenanceEpoch = growthEnd + 600
      settledLayer = undefined
    }

    function introTime(ms: number) {
      return ms + (growthEnd - introDuration) * (1 - (1 - clamp(ms / introDuration)) ** 1.75)
    }

    function pathProgress(path: GrowingPath, elapsed: number) {
      // The trace travels one lead interval ahead of the packet on exactly the same arc.
      return botanicalProgress(path, elapsed + leadEpoch)
    }

    function scaffoldVisibility(elapsed: number) {
      return 1 - smoothstep((elapsed - 6200) / Math.min(26000, growthEnd - 6200))
    }

    function botanicalProgress(path: GrowingPath, elapsed: number) {
      const distance = Math.max(0, elapsed - leadEpoch - path.flowDelay) * (path.travelSpeed ?? flowSpeed(path.kind))
      return clamp(distance / Math.max(1, path.length))
    }

    function passageAge(path: GrowingPath, distance: number, elapsed: number) {
      return elapsed - (leadEpoch + path.flowDelay + distance / flowSpeed(path.kind))
    }

    function passageMaturity(path: GrowingPath, distance: number, elapsed: number) {
      return smoothstep(passageAge(path, distance, elapsed) / 7200)
    }

    function drawPartialPolyline(path: GrowingPath, progress: number, color: string, lineWidth: number, alpha: number, glow = 0) {
      if (progress <= 0) return
      const visible = path.length * progress
      context.beginPath()
      context.moveTo(path.samples[0].x, path.samples[0].y)

      for (let index = 1; index < path.samples.length; index++) {
        if (path.cumulative[index] <= visible) {
          context.lineTo(path.samples[index].x, path.samples[index].y)
        } else {
          const point = pointAlong(path, visible)
          context.lineTo(point.x, point.y)
          break
        }
      }

      context.globalAlpha = alpha
      context.strokeStyle = color
      context.lineWidth = lineWidth
      context.lineCap = 'round'
      context.lineJoin = 'round'
      context.shadowColor = color
      context.shadowBlur = glow
      context.stroke()
      context.shadowBlur = 0
    }

    function drawCircuitLayer(elapsed: number) {
      const scaffold = scaffoldVisibility(elapsed)
      for (const path of botanicalPaths) {
        const progress = pathProgress(path, elapsed)
        if (progress <= 0) continue
        const ageAtTip = passageAge(path, path.length, elapsed)
        const opacity = (1 - smoothstep(ageAtTip / 2800)) * 0.72 ** path.depth
        if (opacity > 0) drawPartialPolyline(path, progress, palette.circuit, 1.2, opacity * 0.74)
      }

      for (const path of circuitPaths) {
        const circuitAlpha = lerp(path.kind === 'root' ? 0.56 : 0, 0.86, scaffold)
        if (circuitAlpha <= 0.004) continue
        const progress = pathProgress(path, elapsed)
        if (progress <= 0) continue
        drawPartialPolyline(path, progress, path.color, path.widthStart, circuitAlpha, scaffold * 5)

        for (let index = 1; index < path.samples.length; index++) {
          const nodeDistance = path.cumulative[index]
          if (nodeDistance > path.length * progress) continue
          const node = path.samples[index]
          context.save()
          context.translate(node.x, node.y)
          context.rotate(Math.PI / 4)
          context.globalAlpha = circuitAlpha * 0.68
          context.fillStyle = path.color
          context.fillRect(-1.6, -1.6, 3.2, 3.2)
          context.restore()
        }
      }
    }

    function drawTaperedPath(path: GrowingPath, progress: number, elapsed: number, shadowColor: string, fillColor: string, detailColor: string) {
      if (progress <= 0) return
      const visibleDistance = path.length * progress
      const sketchWidth = path.kind === 'branch' || path.kind === 'vine' ? 0.82 : 1.15

      context.lineCap = 'round'
      context.lineJoin = 'round'
      for (let pass = 0; pass < 2; pass++) {
        for (let index = 1; index < path.samples.length; index++) {
          const startDistance = path.cumulative[index - 1]
          if (startDistance >= visibleDistance) break
          const endDistance = Math.min(path.cumulative[index], visibleDistance)
          const middleDistance = (startDistance + endDistance) * 0.5
          const amount = middleDistance / path.length
          const settled = passageMaturity(path, middleDistance, elapsed)
          const fullWidth = lerp(path.widthStart, path.widthEnd, amount)
          const widthAtPoint = lerp(Math.min(sketchWidth, fullWidth), fullWidth, settled)
          const start = path.samples[index - 1]
          const end = endDistance === path.cumulative[index] ? path.samples[index] : pointAlong(path, endDistance)
          context.beginPath()
          context.moveTo(start.x, start.y)
          context.lineTo(end.x, end.y)
          context.strokeStyle = pass === 0 ? shadowColor : fillColor
          context.globalAlpha = pass === 0 ? lerp(0.05, 0.72, settled) : lerp(0.24, 0.91, settled)
          const outlinePadding = Math.min(3.5, Math.max(0.68, widthAtPoint * 0.38))
          context.lineWidth = Math.max(0.45, widthAtPoint + (pass === 0 ? outlinePadding : 0))
          context.stroke()
        }
      }

      if (path.kind === 'trunk' || (path.kind === 'branch' && path.depth < 2)) {
        context.strokeStyle = detailColor
        context.lineWidth = 0.7
        for (let distance = 15; distance < path.length * progress; distance += 18 + path.depth * 5) {
          const detail = smoothstep((passageAge(path, distance, elapsed) - 3600) / 4200)
          if (detail <= 0) continue
          const point = pointAlong(path, distance)
          const normalX = -point.ty
          const normalY = point.tx
          const mark = Math.max(3, lerp(path.widthStart, path.widthEnd, distance / path.length) * 0.32)
          context.globalAlpha = detail * 0.38
          context.beginPath()
          context.moveTo(point.x - normalX * mark, point.y - normalY * mark)
          context.lineTo(point.x + normalX * mark * 0.45 + point.tx * 3, point.y + normalY * mark * 0.45 + point.ty * 3)
          context.stroke()
        }
      }
    }

    function drawBranchCollar(path: GrowingPath, elapsed: number) {
      if (path.kind !== 'branch' || !path.parent) return
      const progress = botanicalProgress(path, elapsed)
      if (progress <= 0.015) return

      const parent = treePaths.find((candidate) => candidate.id === path.parent)
      if (!parent) return
      const start = path.samples[0]
      const junctionDistance = nearestDistance(parent, start)
      const parentVisible = parent.length * botanicalProgress(parent, elapsed)
      if (parentVisible + 2 < Math.min(junctionDistance, parent.length * 0.985)) return

      const bodyScale = passageMaturity(path, 0, elapsed)
      if (bodyScale <= 0.02) return

      const collarDistance = Math.min(path.length * progress, Math.max(7, path.widthStart * bodyScale * 1.9))
      if (collarDistance < 1.5) return
      const parentAnchor = pointAlong(parent, junctionDistance)
      const shoulder = pointAlong(path, Math.min(path.length, Math.max(1.5, collarDistance * 0.18)))
      const neck = pointAlong(path, collarDistance)
      const neckWidth = lerp(path.widthStart, path.widthEnd, collarDistance / path.length) * bodyScale * 0.5
      const baseSpan = Math.max(0.65, path.widthStart * bodyScale * 0.48)
      const edgeA = { x: neck.x - neck.ty * neckWidth, y: neck.y + neck.tx * neckWidth }
      const edgeB = { x: neck.x + neck.ty * neckWidth, y: neck.y - neck.tx * neckWidth }
      const baseA = { x: start.x - parentAnchor.tx * baseSpan, y: start.y - parentAnchor.ty * baseSpan }
      const baseB = { x: start.x + parentAnchor.tx * baseSpan, y: start.y + parentAnchor.ty * baseSpan }
      const gradient = context.createLinearGradient(start.x, start.y, neck.x, neck.y)
      gradient.addColorStop(0, parent.color)
      gradient.addColorStop(0.5, path.color)
      gradient.addColorStop(1, path.color)

      context.save()
      context.fillStyle = gradient
      context.globalAlpha = 0.94 * bodyScale
      context.beginPath()
      context.moveTo(baseA.x, baseA.y)
      context.bezierCurveTo(start.x + shoulder.tx * collarDistance * 0.26 - shoulder.ty * baseSpan * 0.38, start.y + shoulder.ty * collarDistance * 0.26 + shoulder.tx * baseSpan * 0.38, edgeA.x - neck.tx * collarDistance * 0.22, edgeA.y - neck.ty * collarDistance * 0.22, edgeA.x, edgeA.y)
      context.lineTo(edgeB.x, edgeB.y)
      context.bezierCurveTo(edgeB.x - neck.tx * collarDistance * 0.22, edgeB.y - neck.ty * collarDistance * 0.22, start.x + shoulder.tx * collarDistance * 0.26 + shoulder.ty * baseSpan * 0.38, start.y + shoulder.ty * collarDistance * 0.26 - shoulder.tx * baseSpan * 0.38, baseB.x, baseB.y)
      context.closePath()
      context.fill()

      context.strokeStyle = palette.barkLight
      context.lineWidth = Math.max(0.38, neckWidth * 0.12)
      context.globalAlpha = 0.16 * bodyScale
      context.beginPath()
      context.moveTo(start.x + shoulder.tx * 1.5, start.y + shoulder.ty * 1.5)
      context.quadraticCurveTo(lerp(start.x, neck.x, 0.52) - neck.ty * neckWidth * 0.18, lerp(start.y, neck.y, 0.52) + neck.tx * neckWidth * 0.18, neck.x, neck.y)
      context.stroke()
      context.restore()
    }

    function drawCactusDetails(path: GrowingPath, progress: number, maturity: number, elapsed: number) {
      if (maturity < 0.32 || progress < 0.25) return
      const detail = smoothstep((maturity - 0.32) / 0.68)
      // Let ridges and spines follow the swelling stem, behind the growing tip.
      const visible = Math.min(path.length * progress, Math.max(0, passageAge(path, 0, elapsed) - 5000) * flowSpeed(path.kind))
      const offsets = [-0.3, -0.12, 0.12, 0.3]

      for (const offset of offsets) {
        context.beginPath()
        let started = false
        for (let distance = 0; distance <= visible; distance += 7) {
          const point = pointAlong(path, distance)
          const bodyWidth = lerp(path.widthStart, path.widthEnd, distance / path.length) * passageMaturity(path, distance, elapsed)
          const x = point.x - point.ty * bodyWidth * offset
          const y = point.y + point.tx * bodyWidth * offset
          if (!started) {
            context.moveTo(x, y)
            started = true
          } else context.lineTo(x, y)
        }
        context.strokeStyle = offset < 0 ? palette.cactusDark : palette.cactusLight
        context.lineWidth = 0.72
        context.globalAlpha = detail * 0.46
        context.stroke()
      }

      if (maturity < 0.58) return
      const spineAlpha = smoothstep((maturity - 0.58) / 0.42)
      for (let distance = 18; distance < visible - 8; distance += 17) {
        const point = pointAlong(path, distance)
        const bodyWidth = lerp(path.widthStart, path.widthEnd, distance / path.length) * passageMaturity(path, distance, elapsed)
        for (const side of [-1, 1]) {
          const centerX = point.x - point.ty * bodyWidth * 0.32 * side
          const centerY = point.y + point.tx * bodyWidth * 0.32 * side
          context.fillStyle = palette.cream
          context.globalAlpha = spineAlpha * 0.48 * smoothstep((visible - 8 - distance) / 24)
          context.beginPath()
          context.arc(centerX, centerY, 1.15, 0, Math.PI * 2)
          context.fill()
          context.strokeStyle = palette.cream
          context.lineWidth = 0.42
          for (let ray = 0; ray < 4; ray++) {
            const angle = ray * Math.PI * 0.5 + path.phase * 2.4
            const length = 3.2 + ((ray + Math.round(distance)) % 3)
            context.beginPath()
            context.moveTo(centerX, centerY)
            context.lineTo(centerX + Math.cos(angle) * length, centerY + Math.sin(angle) * length)
            context.stroke()
          }
        }
      }

      context.strokeStyle = palette.cactusDark
      context.lineWidth = 1.05
      context.globalAlpha = spineAlpha * 0.36
      for (let distance = 68 + path.phase * 32; distance < visible - 24; distance += 112) {
        const point = pointAlong(path, distance)
        const normalX = -point.ty
        const normalY = point.tx
        const bodyWidth = lerp(path.widthStart, path.widthEnd, distance / path.length) * passageMaturity(path, distance, elapsed)
        const scarWidth = bodyWidth * 0.22
        context.beginPath()
        context.moveTo(point.x - normalX * scarWidth, point.y - normalY * scarWidth)
        context.quadraticCurveTo(point.x + point.tx * 3, point.y + point.ty * 3, point.x + normalX * scarWidth, point.y + normalY * scarWidth)
        context.stroke()
      }
    }

    function leafVisualState(leaf: Leaf, elapsed: number) {
      const growth = smoothstep((elapsed - leaf.birth) / 5200)
      if (growth <= 0) return null
      const breeze = Math.sin(activeTime * 0.00135 - leaf.x * 0.009 + leaf.y * 0.005)
      const clusterSway = breeze * 0.115 + Math.sin(activeTime * 0.0021 + leaf.cluster * 0.87) * 0.045
      const localSway = Math.sin(activeTime * 0.0026 + leaf.phase) * 0.035
      const size = leaf.size * growth
      const leafX = lerp(leaf.stemX, leaf.x + breeze * leaf.size * 0.18, growth)
      const leafY = lerp(leaf.stemY, leaf.y, growth)
      const angle = leaf.angle + clusterSway + localSway + (1 - growth) * 0.65
      return {
        growth,
        size,
        leafX,
        leafY,
        angle,
        baseX: leafX - Math.cos(angle) * size * 0.12,
        baseY: leafY - Math.sin(angle) * size * 0.12,
      }
    }

    function drawLeaf(leaf: Leaf, elapsed: number) {
      const state = leafVisualState(leaf, elapsed)
      if (!state) return

      context.save()
      context.strokeStyle = leaf.tier === 2 ? palette.leafMid : palette.barkLight
      context.lineWidth = Math.max(0.62, leaf.size * 0.082)
      context.globalAlpha = 0.62 * state.growth
      context.beginPath()
      context.moveTo(leaf.stemX, leaf.stemY)
      context.quadraticCurveTo(lerp(leaf.stemX, state.baseX, 0.58) + Math.sin(leaf.phase) * 1.5, lerp(leaf.stemY, state.baseY, 0.58) + Math.cos(leaf.phase) * 1.5, state.baseX, state.baseY)
      context.stroke()
      context.translate(state.leafX, state.leafY)
      context.rotate(state.angle)
      context.scale(1, 0.88 + state.growth * 0.12)
      context.globalAlpha = (0.76 + leaf.tier * 0.07) * state.growth
      context.fillStyle = leafColors[leaf.color]
      context.strokeStyle = leaf.tier === 2 ? palette.leafMid : palette.leafDark
      context.lineWidth = 0.72
      context.beginPath()
      context.moveTo(-state.size * 0.12, 0)
      context.bezierCurveTo(state.size * 0.18, -state.size * 0.52, state.size * 0.78, -state.size * 0.42, state.size, 0)
      context.bezierCurveTo(state.size * 0.76, state.size * 0.43, state.size * 0.2, state.size * 0.5, -state.size * 0.12, 0)
      context.closePath()
      context.fill()
      context.stroke()

      context.globalAlpha *= 0.48
      context.strokeStyle = palette.leafLight
      context.lineWidth = 0.48
      context.beginPath()
      context.moveTo(0, 0)
      context.lineTo(state.size * 0.82, 0)
      context.stroke()
      context.restore()
    }

    function drawSucculent(succulent: Succulent, elapsed: number) {
      const paletteSets = [
        ['#173c34', '#397a68', '#73b99a'],
        ['#243d32', '#52795c', '#91b987'],
        ['#203845', '#426b78', '#79aeb1'],
      ]
      const colors = paletteSets[succulent.color]
      const breathe = 0.985 + Math.sin(activeTime * 0.00042 + succulent.phase) * 0.015
      const baseGrowth = smoothstep((elapsed - succulent.birth) / 4300)
      if (baseGrowth <= 0) return

      context.save()
      context.translate(succulent.x, succulent.y)
      context.fillStyle = palette.ink
      context.globalAlpha = 0.42 * baseGrowth
      context.beginPath()
      context.ellipse(0, 1.5, succulent.size * 0.48 * baseGrowth, succulent.size * 0.11 * baseGrowth, 0, 0, Math.PI * 2)
      context.fill()

      if (succulent.variant === 1) {
        context.translate(0, -succulent.size * 0.06 * baseGrowth)
        context.scale(breathe, breathe)
        const leafCount = 9
        for (let index = 0; index < leafCount; index++) {
          const growth = smoothstep((elapsed - succulent.birth - index * 105) / 3600)
          if (growth <= 0) continue
          const fan = index / (leafCount - 1) - 0.5
          const angle = -Math.PI / 2 + fan * 1.72 + Math.sin(index * 5.73 + succulent.phase) * 0.055
          const length = succulent.size * (0.72 + (1 - Math.abs(fan)) * 0.5) * growth
          const leafWidth = succulent.size * (0.12 + (1 - Math.abs(fan)) * 0.055) * growth
          context.save()
          context.rotate(angle)
          context.fillStyle = colors[index % 3]
          context.strokeStyle = palette.ink
          context.lineWidth = 0.55
          context.globalAlpha = 0.92
          context.beginPath()
          context.moveTo(0, 0)
          context.bezierCurveTo(length * 0.22, -leafWidth, length * 0.72, -leafWidth * 0.5, length, 0)
          context.bezierCurveTo(length * 0.69, leafWidth * 0.46, length * 0.2, leafWidth, 0, 0)
          context.closePath()
          context.fill()
          context.stroke()
          context.strokeStyle = palette.mint
          context.globalAlpha = 0.32
          context.lineWidth = 0.4
          context.beginPath()
          context.moveTo(length * 0.12, 0)
          context.lineTo(length * 0.82, 0)
          context.stroke()
          context.restore()
        }
        context.restore()
        return
      }

      if (succulent.variant === 3) {
        context.scale(breathe, breathe)
        const stemGrowth = smoothstep((elapsed - succulent.birth) / 3300)
        context.strokeStyle = palette.leafMid
        context.lineWidth = Math.max(1.2, succulent.size * 0.13)
        context.lineCap = 'round'
        context.globalAlpha = 0.86
        context.beginPath()
        context.moveTo(0, 0)
        context.quadraticCurveTo(succulent.size * 0.08, -succulent.size * 0.56 * stemGrowth, -succulent.size * 0.04, -succulent.size * 1.15 * stemGrowth)
        context.stroke()
        for (let pair = 0; pair < 3; pair++) {
          const growth = smoothstep((elapsed - succulent.birth - 700 - pair * 420) / 3000)
          if (growth <= 0) continue
          const y = -succulent.size * (0.35 + pair * 0.31) * stemGrowth
          for (const side of [-1, 1]) {
            const x = side * succulent.size * (0.16 + pair * 0.015)
            context.save()
            context.translate(x, y)
            context.rotate(side * (-0.38 + pair * 0.08))
            context.scale(growth, growth)
            context.fillStyle = colors[Math.min(2, pair + 1)]
            context.strokeStyle = palette.ink
            context.lineWidth = 0.5
            context.globalAlpha = 0.92
            context.beginPath()
            context.ellipse(side * succulent.size * 0.18, 0, succulent.size * 0.27, succulent.size * 0.15, 0, 0, Math.PI * 2)
            context.fill()
            context.stroke()
            context.restore()
          }
        }
        context.restore()
        return
      }

      context.translate(0, -succulent.size * 0.2 * baseGrowth)
      context.scale(breathe, breathe * 0.64)

      const rings = [
        { count: 9, length: 1, width: 0.36, offset: 0 },
        { count: 7, length: 0.72, width: 0.33, offset: 0.24 },
        { count: 5, length: 0.46, width: 0.27, offset: 0.51 },
      ]

      rings.forEach((ring, ringIndex) => {
        const growth = smoothstep((elapsed - succulent.birth - ringIndex * 850) / 4300)
        if (growth <= 0) return
        for (let index = 0; index < ring.count; index++) {
          const angleVariation = Math.sin((index + 1) * 7.31 + ringIndex * 3.17 + succulent.phase) * 0.09
          const lengthVariation = 1 + Math.sin((index + 1) * 11.73 + ringIndex * 5.29 + succulent.phase) * 0.08
          const angle = (index / ring.count) * Math.PI * 2 + ring.offset + succulent.phase * 0.08 + angleVariation
          const length = succulent.size * ring.length * growth * lengthVariation
          const petalWidth = succulent.size * ring.width * growth
          context.save()
          context.rotate(angle)
          context.fillStyle = colors[Math.min(colors.length - 1, ringIndex)]
          context.strokeStyle = palette.ink
          context.lineWidth = 0.55
          context.globalAlpha = 0.88
          context.beginPath()
          context.moveTo(0, 0)
          context.bezierCurveTo(length * 0.22, -petalWidth, length * 0.76, -petalWidth * 0.72, length, 0)
          context.bezierCurveTo(length * 0.76, petalWidth * 0.72, length * 0.22, petalWidth, 0, 0)
          context.closePath()
          context.fill()
          context.stroke()
          context.strokeStyle = palette.mint
          context.globalAlpha = 0.34
          context.lineWidth = 0.42
          context.beginPath()
          context.moveTo(length * 0.08, 0)
          context.lineTo(length * 0.82, 0)
          context.stroke()
          context.restore()
        }
      })
      context.fillStyle = colors[2]
      context.globalAlpha = 0.95
      context.beginPath()
      context.arc(0, 0, succulent.size * 0.13 * baseGrowth, 0, Math.PI * 2)
      context.fill()
      context.restore()
    }

    function drawBlossom(blossom: Blossom, elapsed: number) {
      const age = elapsed - blossom.birth
      const budGrowth = smoothstep(age / 1800)
      if (budGrowth <= 0) return
      const open = smoothstep((age - 1250) / 3900)
      const sway = Math.sin(activeTime * 0.00145 + blossom.phase) * 0.055

      context.save()
      context.translate(blossom.x, blossom.y)
      context.rotate(blossom.angle + sway)
      context.translate(blossom.size * (0.12 + open * blossom.lift) * budGrowth, 0)
      context.scale(1, 0.88)

      // A compact bud sits directly on the cactus crown before the petals unfold.
      context.save()
      context.scale(budGrowth, 0.52 + budGrowth * 0.48)
      context.fillStyle = blossom.color
      context.strokeStyle = blossom.accent
      context.globalAlpha = 0.9 * (1 - open * 0.8)
      context.lineWidth = 0.55
      context.beginPath()
      context.ellipse(blossom.size * 0.18, 0, blossom.size * 0.42, blossom.size * 0.28, 0, 0, Math.PI * 2)
      context.fill()
      context.stroke()
      context.restore()

      const drawPetalLayer = (count: number, spread: number, lengthScale: number, widthScale: number, baseColor: string, tipColor: string, shift: number, alpha: number) => {
        context.save()
        context.translate(-blossom.size * 0.06, shift * open)
        for (let index = 0; index < count; index++) {
          const centered = count === 1 ? 0 : index / (count - 1) - 0.5
          const angle = centered * spread * (0.18 + open * 0.82)
          const length = blossom.size * lengthScale * (0.3 + open * 0.7)
          const petalWidth = blossom.size * widthScale * (0.24 + open * 0.76)
          context.save()
          context.rotate(angle)
          const petalGradient = context.createLinearGradient(0, -petalWidth * 0.5, length, petalWidth * 0.35)
          petalGradient.addColorStop(0, blossom.shadow)
          petalGradient.addColorStop(0.42, baseColor)
          petalGradient.addColorStop(1, tipColor)
          context.fillStyle = petalGradient
          context.strokeStyle = tipColor
          context.lineWidth = 0.42
          context.globalAlpha = (0.22 + open * 0.76) * alpha
          context.beginPath()
          context.moveTo(-blossom.size * 0.08, 0)
          context.bezierCurveTo(length * 0.16, -petalWidth * 0.9, length * 0.68, -petalWidth * 0.78, length, 0)
          context.bezierCurveTo(length * 0.74, petalWidth * 0.58, length * 0.2, petalWidth * 0.96, -blossom.size * 0.08, 0)
          context.closePath()
          context.fill()
          context.stroke()
          context.strokeStyle = blossom.accent
          context.lineWidth = 0.38
          context.globalAlpha *= 0.32
          context.beginPath()
          context.moveTo(length * 0.08, 0)
          context.quadraticCurveTo(length * 0.48, -petalWidth * 0.12, length * 0.84, 0)
          context.stroke()
          context.restore()
        }
        context.restore()
      }

      // Rear petals establish the silhouette; inner petals and a shadowed bowl add depth.
      drawPetalLayer(9, 2.35, 1.28, 0.36, blossom.shadow, blossom.color, -blossom.size * 0.05, 0.82)
      drawPetalLayer(7, 1.72, 1.04, 0.32, blossom.color, blossom.accent, 0, 0.94)

      context.fillStyle = blossom.shadow
      context.globalAlpha = 0.58 * open
      context.beginPath()
      context.ellipse(0, blossom.size * 0.02, blossom.size * 0.3 * open, blossom.size * 0.17 * open, 0, 0, Math.PI * 2)
      context.fill()

      const stamenGrowth = smoothstep((open - 0.48) / 0.52)
      context.strokeStyle = '#ffd978'
      context.fillStyle = '#ffe8a8'
      context.lineWidth = 0.45
      context.globalAlpha = 0.78 * stamenGrowth
      for (let index = 0; index < 5; index++) {
        const angle = -0.48 + index * 0.24
        const length = blossom.size * (0.42 + (index % 2) * 0.08) * stamenGrowth
        context.beginPath()
        context.moveTo(0, 0)
        context.lineTo(Math.cos(angle) * length, Math.sin(angle) * length)
        context.stroke()
        context.beginPath()
        context.arc(Math.cos(angle) * length, Math.sin(angle) * length, 0.75, 0, Math.PI * 2)
        context.fill()
      }

      // A brighter foreground lip overlaps the center, giving the bloom a cupped profile.
      drawPetalLayer(5, 1.08, 0.8, 0.3, blossom.color, blossom.accent, blossom.size * 0.08, 1)
      context.restore()
    }

    function drawWood(elapsed: number) {
      const drawPlantPath = (path: GrowingPath) => {
        const progress = botanicalProgress(path, elapsed)
        if (progress <= 0) return
        const detailDistance = Math.min(path.length * progress, path.length * 0.35)
        const localMaturity = passageMaturity(path, detailDistance, elapsed)

        if (path.kind === 'cactus') {
          drawTaperedPath(path, progress, elapsed, palette.ink, path.color, palette.cactusLight)
          drawCactusDetails(path, progress, localMaturity, elapsed)
        } else if (path.kind === 'trunk' || path.kind === 'branch') {
          drawTaperedPath(path, progress, elapsed, palette.ink, path.color, palette.barkLight)
        } else if (path.kind === 'vine') {
          drawTaperedPath(path, progress, elapsed, palette.ink, palette.leafMid, palette.leafLight)
        }
      }

      for (let i = cactusPaths.length - 1; i >= 0; i--) drawPlantPath(cactusPaths[i])
      for (const path of vinePaths) drawPlantPath(path)
      for (let i = branches.length - 1; i >= 0; i--) drawPlantPath(branches[i])
      drawPlantPath(treePaths[0])
      for (const path of branches) drawBranchCollar(path, elapsed)
    }

    function drawFoliage(elapsed: number) {
      for (const leaf of leaves) drawLeaf(leaf, elapsed)
      for (const succulent of succulents) drawSucculent(succulent, elapsed)
      for (const blossom of blossoms) drawBlossom(blossom, elapsed)
    }

    function packetColor(cycle: number) {
      const hash = Math.abs(Math.sin((cycle + 1) * 12.9898))
      if (hash > 0.94) return palette.ember
      return Math.abs(cycle) % 2 === 0 ? palette.cyan : palette.mint
    }

    function pulseState(path: GrowingPath, elapsed: number, echo = false): PulseState | null {
      const speed = path.travelSpeed ?? flowSpeed(path.kind)
      const transitTime = path.length / speed + Math.min(70 / speed, 900)

      if (!echo) {
        const leadTime = elapsed - leadEpoch - path.flowDelay
        if (leadTime >= 0 && leadTime <= transitTime) return { cycle: 0, cycleTime: leadTime, lead: true }
      }

      const maintenanceTime = elapsed - maintenanceEpoch - (path.flowDelay + (echo ? 420 : 0)) / waveSpeed
      if (maintenanceTime < 0) return null
      const cycle = 1 + Math.floor(maintenanceTime / networkPeriod)
      const cycleTime = (maintenanceTime % networkPeriod) * waveSpeed
      if (cycleTime > transitTime) return null
      return { cycle, cycleTime, lead: false }
    }

    function pathHash(value: string) {
      let hash = 2166136261
      for (let index = 0; index < value.length; index++) {
        hash ^= value.charCodeAt(index)
        hash = Math.imul(hash, 16777619)
      }
      return hash >>> 0
    }

    function branchCarriesWave(path: GrowingPath, cycle: number, mobile: boolean): boolean {
      if (path.kind !== 'branch') return true
      const selectionDepth = mobile ? 1 : 2
      if (path.depth < selectionDepth) return true
      const parent = treePaths.find((candidate) => candidate.id === path.parent)
      if (parent?.kind === 'branch' && !branchCarriesWave(parent, cycle, mobile)) return false
      const siblings = treePaths.filter((candidate) => candidate.kind === 'branch' && candidate.parent === path.parent && candidate.depth === path.depth)
      if (siblings.length <= 1) return true
      const selected = (((pathHash(`${path.parent}:${path.depth}`) + cycle) % siblings.length) + siblings.length) % siblings.length
      return siblings[selected]?.id === path.id
    }

    function drawJunctionRipple(point: Sample, color: string, age: number, energy: number) {
      if (age < 0 || age > 520) return
      const progress = age / 520
      context.globalCompositeOperation = 'lighter'
      context.strokeStyle = color
      context.lineWidth = 1.2
      context.globalAlpha = (1 - progress) * 0.62 * energy
      context.beginPath()
      context.arc(point.x, point.y, 3 + progress * 12, 0, Math.PI * 2)
      context.stroke()
      context.globalCompositeOperation = 'source-over'
    }

    function drawPacket(path: GrowingPath, elapsed: number, echo = false) {
      const pulse = pulseState(path, elapsed, echo)
      if (!pulse) return
      const speed = path.travelSpeed ?? flowSpeed(path.kind)
      const distance = pulse.cycleTime * speed
      if (distance < 0 || distance > path.length + 70) return
      const isBotanicalPath = path.kind !== 'root' && path.kind !== 'seedling'
      const fade = 1 - smoothstep((distance - path.length) / Math.min(48, speed * 900))
      const energy = fade * (pulse.lead ? 0.9 : echo ? 0.15 : 0.54) * (path.kind === 'branch' ? 0.72 ** path.depth : 1)
      const color = packetColor(pulse.cycle)
      const sprite = packetSprites.get(color)
      if (!sprite) return
      const trailSamples = pulse.lead ? (width < 760 ? 7 : 10) : width < 760 ? 4 : 5
      const trailLength = pulse.lead ? (path.kind === 'root' ? 58 : 42) : path.kind === 'root' ? 32 : 25
      context.save()
      context.globalCompositeOperation = 'lighter'

      for (let index = trailSamples - 1; index >= 0; index--) {
        const amount = index / Math.max(1, trailSamples - 1)
        const sampleDistance = distance - amount * trailLength
        if (sampleDistance < 0 || sampleDistance > path.length) continue
        const point = pointAlong(path, sampleDistance)
        const tailEnergy = (1 - amount) ** 2 * energy
        const size = pulse.lead ? lerp(7, 20, tailEnergy) : lerp(4, 12, tailEnergy)
        context.globalAlpha = tailEnergy * (pulse.lead ? 0.76 : 0.42)
        context.drawImage(sprite, point.x - size / 2, point.y - size / 2, size, size)
      }

      if (distance <= path.length) {
        const head = pointAlong(path, distance)
        const angle = Math.atan2(head.ty, head.tx)
        context.translate(head.x, head.y)
        context.rotate(angle)
        context.globalAlpha = energy
        context.fillStyle = palette.cream
        context.beginPath()
        context.ellipse(0, 0, pulse.lead ? 2.8 : 1.45, pulse.lead ? 1.45 : 0.8, 0, 0, Math.PI * 2)
        context.fill()
      }
      context.restore()

      if (path.parent && path.depth < 2) drawJunctionRipple(path.samples[0], color, pulse.cycleTime, energy)

      for (let index = 1; !isBotanicalPath && index < path.samples.length - 1; index++) {
        const arrival = path.cumulative[index] / speed
        drawJunctionRipple(path.samples[index], color, pulse.cycleTime - arrival, energy)
      }

      if (pulse.lead && distance > path.length) {
        const terminalAge = (distance - path.length) / speed
        const end = path.samples[path.samples.length - 1]
        if (terminalAge < 720) {
          context.save()
          context.globalCompositeOperation = 'lighter'
          for (let glint = 0; glint < 3; glint++) {
            const angle = path.phase * 12 + glint * 2.1
            const radius = terminalAge * 0.012 * (glint + 1)
            const size = 7 * (1 - terminalAge / 720)
            context.globalAlpha = (1 - terminalAge / 720) * 0.45
            context.drawImage(sprite, end.x + Math.cos(angle) * radius - size / 2, end.y + Math.sin(angle) * radius - size / 2, size, size)
          }
          context.restore()
        }
      }
    }

    function drawFlow(elapsed: number) {
      const mobile = width < 760
      const maxPaths = mobile ? 32 : 64
      let maintenanceRendered = 0

      for (const path of flowPaths) {
        const pulse = pulseState(path, elapsed)
        if (!pulse) continue
        if (!pulse.lead) {
          if (maintenanceRendered >= maxPaths) continue
          if (!branchCarriesWave(path, pulse.cycle, mobile)) continue
        }
        drawPacket(path, elapsed)
        if (!pulse.lead && ((pulse.cycle % 5) + 5) % 5 === 2) drawPacket(path, elapsed, true)
        if (!pulse.lead) maintenanceRendered++
      }
    }

    function drawAtmosphere(elapsed: number, maturity: number) {
      for (const speck of specks) {
        const glow = Math.max(0, Math.sin(elapsed * speck.speed * 2 + speck.phase)) ** 2
        if (glow < 0.01) continue
        const x = speck.x + Math.cos(elapsed * 0.00056 + speck.phase) * 10
        const y = speck.y + Math.sin(elapsed * 0.00042 + speck.phase) * 16
        const size = speck.size * 9
        const sprite = packetSprites.get(palette.mint)
        if (sprite) {
          context.globalAlpha = glow * (0.22 + maturity * 0.36)
          context.drawImage(sprite, x - size / 2, y - size / 2, size, size)
        }
      }
    }

    function render(staticFrame = false) {
      // Keep the wave and the growth it triggers on one clock. Wind uses real time.
      const elapsed = staticFrame || previewMature ? growthEnd + activeTime : introTime(activeTime)

      context.clearRect(0, 0, width, height)
      if (settledLayer) {
        context.drawImage(settledLayer, 0, 0, width, height)
      } else {
        hero?.style.setProperty('--scaffold-opacity', scaffoldVisibility(elapsed).toFixed(3))
        drawCircuitLayer(elapsed)
        drawWood(elapsed)
        // Only cache the stationary geometry. Leaves, blossoms and pulses stay live.
        if (elapsed >= growthEnd && !staticFrame) {
          const layer = document.createElement('canvas')
          layer.width = canvas.width
          layer.height = canvas.height
          const target = layer.getContext('2d')
          if (target) {
            target.drawImage(canvas, 0, 0)
            settledLayer = layer
          }
        }
      }
      drawFoliage(elapsed)
      drawAtmosphere(activeTime, smoothstep(elapsed / growthEnd))
      if (!staticFrame) drawFlow(elapsed)
      context.globalAlpha = 1
      context.globalCompositeOperation = 'source-over'
      context.shadowBlur = 0
    }

    function resize() {
      const bounds = canvas.getBoundingClientRect()
      const ratio = Math.min(window.devicePixelRatio || 1, bounds.width < 760 ? 1.5 : 2)
      if (width === bounds.width && height === bounds.height && canvas.width === Math.round(width * ratio)) return
      width = Math.max(1, bounds.width)
      height = Math.max(1, bounds.height)
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      buildScene()
      render(reduceMotion.matches)
    }

    function animate(time: number) {
      if (!isVisible || !isPageVisible || reduceMotion.matches) return
      if (lastFrame) activeTime += clamp(time - lastFrame, 0, 50)
      lastFrame = time
      render()
      animationFrame = window.requestAnimationFrame(animate)
    }

    function startAnimation() {
      window.cancelAnimationFrame(animationFrame)
      if (!reduceMotion.matches && isVisible && isPageVisible) {
        lastFrame = 0
        animationFrame = window.requestAnimationFrame(animate)
      }
    }

    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(canvas)

    const visibilityObserver = new IntersectionObserver(
      ([entry]) => {
        isVisible = entry.isIntersecting
        startAnimation()
      },
      { threshold: 0.02 }
    )
    visibilityObserver.observe(canvas)

    document.addEventListener('visibilitychange', () => {
      isPageVisible = !document.hidden
      startAnimation()
    })

    reduceMotion.addEventListener('change', () => {
      if (reduceMotion.matches) {
        window.cancelAnimationFrame(animationFrame)
        render(true)
      } else {
        activeTime = 0
        settledLayer = undefined
        startAnimation()
      }
    })

    resize()
    startAnimation()
  }
}
