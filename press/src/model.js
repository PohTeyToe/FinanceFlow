import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { labels, dollars } from './tape.js'

const pi = Math.PI
const ink = 0x222425, iron = 0x444846, stone = 0xd0cabe, porcelain = 0xfff5db
const orange = 0xff5021, copper = 0xbb3814, green = 0x118057, mint = 0x8de3ab
const steel = 0x9c9d99
const clamp = t => Math.max(0, Math.min(1, t))
const smooth = t => (t = clamp(t), t * t * (3 - 2 * t))

function texture(w, h) {
  const surface = document.createElement('canvas')
  surface.width = w
  surface.height = h
  const ctx = surface.getContext('2d')
  const map = new T.CanvasTexture(surface)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return { ctx, map }
}

function text(ctx, value, x, y, size, color, mono = false) {
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = 'bold ' + size + 'px ' + (mono ? 'monospace' : 'Arial, sans-serif')
  ctx.fillText(value, x, y)
}

function printNote(ctx, amount) {
  ctx.fillStyle = '#9be8ad'
  ctx.fillRect(0, 0, 512, 256)
  ctx.strokeStyle = '#107652'
  ctx.lineWidth = 6
  ctx.strokeRect(14, 14, 484, 228)
  ctx.lineWidth = 2
  for (let i = 0; i < 9; i++) {
    ctx.beginPath()
    ctx.ellipse(256, 128, 95 + i * 7, 100, i * .3, 0, 2 * pi)
    ctx.stroke()
  }
  ctx.beginPath()
  ctx.arc(256, 128, 82, 0, 2 * pi)
  ctx.fillStyle = '#18795b'
  ctx.fill()
  text(ctx, '$', 256, 137, 155, '#b9f0b1')
  for (const x of [70, 442]) {
    text(ctx, dollars(amount), x, 128, 23, '#07533f', true)
    for (const y of [50, 206]) text(ctx, '✦', x, y, 45, '#10805a')
  }
}

function printTicket(ctx, event, output) {
  const color = !output ? '#242823' : event.status === 'repeat' ? '#16745a' : '#c52e14'
  ctx.fillStyle = '#fffae9'
  ctx.fillRect(0, 0, 512, 256)
  ctx.strokeStyle = color
  ctx.setLineDash([10, 8])
  ctx.lineWidth = 3
  ctx.strokeRect(14, 14, 484, 228)
  ctx.setLineDash([])
  text(ctx, output ? labels[event.status].toUpperCase() : 'PAY ' + dollars(event.amount),
    256, 102, 68, color, true)
  const key = event.key === '_' ? 'NO KEY' : 'KEY ' + event.key
  text(ctx, event.ref && output ? 'RECEIPT ' + event.ref : key, 256, 181, 32, color, true)
}

export function makePress(canvas, onTap) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFSoftShadowMap
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-6, 6, 3, -3, .1, 60)
  camera.position.set(6, 8.3, 15.5)
  camera.lookAt(0, 0, 0)
  const body = new T.Group()
  body.position.set(0, -1.37, 0)
  scene.add(body)

  const materials = new Map(), geometries = new Map()
  const material = color => {
    if (color.isMaterial) return color
    if (!materials.has(color)) materials.set(color, new T.MeshStandardMaterial({
      color, roughness: color === steel ? .27 : .63, metalness: color === steel ? .38 : .04
    }))
    return materials.get(color)
  }
  function part(parent, geometry, color, x, y, z) {
    const mesh = new T.Mesh(geometry, material(color))
    mesh.position.set(x, y, z)
    mesh.receiveShadow = mesh.castShadow = true
    parent.add(mesh)
    return mesh
  }
  function group(parent, x = 0, y = 0, z = 0) {
    const g = new T.Group()
    g.position.set(x, y, z)
    parent.add(g)
    return g
  }
  function box(p, c, x, y, z, w, h, d, r = .04) {
    const key = [w, h, d, r].join(',')
    if (!geometries.has(key)) geometries.set(key, r ? new RoundedBoxGeometry(w,h,d,2,r) : new T.BoxGeometry(w,h,d))
    return part(p, geometries.get(key), c, x, y, z)
  }
  function drum(p, c, x, y, z, r, h, axis = 'y') {
    const key = [r,h].join(',')
    if (!geometries.has(key)) geometries.set(key, new T.CylinderGeometry(r,r,h,36))
    const mesh = part(p, geometries.get(key), c, x, y, z)
    if (axis === 'x') mesh.rotation.z = pi / 2
    if (axis === 'z') mesh.rotation.x = pi / 2
    return mesh
  }
  function decal(parent, map, x, y, z, w, h, top = false, glow = false) {
    const mat = glow ? new T.MeshBasicMaterial({ map }) : new T.MeshStandardMaterial({ map })
    const label = part(parent, new T.PlaneGeometry(w,h), mat, x,y,z)
    label.castShadow = false
    if (top) label.rotation.x = -pi / 2
    return label
  }
  function cable(points, radius, color) {
    const path = new T.CatmullRomCurve3(points.map(v => new T.Vector3(...v)))
    part(body, new T.TubeGeometry(path, 42, radius, 10, false), color, 0,0,0)
  }
  function bolt(x,y,z) {
    drum(body, steel, x,y,z, .065,.035,'z')
    box(body, iron, x,y,z+.02,.082,.017,.009,0).rotation.z = x * 5
  }
  // Soft contact around the feet, with moving cast shadows on the bench.
  const shadow = texture(256,256)
  const fade = shadow.ctx.createRadialGradient(128,128,0,128,128,128)
  fade.addColorStop(0,'rgba(70,25,1,.72)')
  fade.addColorStop(.7,'rgba(86,34,0,.23)')
  fade.addColorStop(1,'rgba(125,55,0,0)')
  shadow.ctx.fillStyle = fade
  shadow.ctx.fillRect(0,0,256,256)
  function shade(p,x,y,z,w,d,opacity = 1) {
    const mesh = part(p, new T.PlaneGeometry(w,d), new T.MeshBasicMaterial({
      map: shadow.map, transparent: true, depthWrite: false, opacity
    }), x,y,z)
    mesh.rotation.x = -pi/2
    mesh.castShadow = mesh.receiveShadow = false
  }
  shade(body, .12,.01,.1, 11.1,5.7)
  const floor = part(body, new T.PlaneGeometry(40,40), new T.ShadowMaterial({ opacity: .175, color: 0x743600 }),0,0,0)
  floor.rotation.x = -pi/2
  floor.castShadow = false

  const sun = new T.DirectionalLight(0xfff6eb, 2.65)
  sun.position.set(-4, 12, 6)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 6, bottom: -6, near: 1, far: 25 })
  sun.shadow.mapSize.set(1536,1536)
  sun.shadow.normalBias = .012
  sun.shadow.bias = -.00025
  const rim = new T.DirectionalLight(0xffe5c2, 1.1)
  rim.position.set(4,5,-6)
  scene.add(new T.HemisphereLight(0xfffcf4,0xc79c67,1.68), sun, rim)

  // Cast housing, rubber feet and drive belt.
  for (const x of [-3.85,3.85]) for (const z of [-1,1]) {
    drum(body, ink, x,.17,z,.29,.32)
    shade(body,x,.02,z,1.2,1)
  }
  box(body, iron,0,.31,0,8.96,.27,2.94,.13)
  box(body, porcelain,0,.65,0,9.22,.66,3.12,.19)
  box(body, stone,0,.99,0,9.01,.11,2.93,.055)
  box(body, ink,0,1.08,0,8.86,.2,2.58,.1)
  const belt = texture(128,128)
  belt.ctx.fillStyle = '#333838'
  belt.ctx.fillRect(0,0,128,128)
  for (let x = 0; x < 128; x += 8) {
    belt.ctx.fillStyle = '#282b2b'
    belt.ctx.fillRect(x,0,3,128)
  }
  belt.ctx.fillStyle = '#111515'
  belt.ctx.fillRect(0,0,9,128)
  belt.ctx.fillStyle = '#545654'
  belt.ctx.fillRect(9,0,4,128)
  belt.map.wrapS = T.RepeatWrapping
  belt.map.repeat.x = 21
  decal(body,belt.map,0,1.185,0,8.47,2.48,true)
  for (const z of [-1.36,1.36]) {
    box(body, steel,0,1.11,z,8.85,.24,.16,.06)
    box(body, porcelain,0,1.14,z,8.95,.18,.15)
  }
  for (const x of [-4.27,4.27]) {
    drum(body, iron,x,.99,0,.2,2.58,'z')
    bolt(x,.69,1.55)
  }
  for (let i=0; i<10; i++) box(body, ink,2.27+i*.15,.65,1.561,.07,.24,.014,.007)
  const badge = texture(640,100)
  badge.ctx.fillStyle = '#222524'
  badge.ctx.fillRect(0,0,640,100)
  text(badge.ctx,'F I N A N C E F L O W',320,53,43,'#fff5dd',true)
  decal(body,badge.map,-2.87,.66,1.566,1.98,.31)
  for (const x of [-1.57,1.82,3.98]) bolt(x,.66,1.57)

  // Feed tray and individual sheets.
  const feed = texture(512,256), note = texture(512,256), receipt = texture(512,256)
  const input = group(body,-3.52,1.22,0)
  box(input,stone,0,.12,0,1.39,.24,2.36,.05)
  for (let i=0; i<6; i++) {
    box(input, i%2 ? porcelain : 0xe3dfce,0,.27+i*.045,0,1.28,.04,2.22,.014)
  }
  for (const z of [-1.21,1.21]) box(input,orange,-.04,.3,z,1.48,.64,.12,.055)
  box(input,orange,-.72,.32,0,.14,.68,2.49,.054)
  decal(input,feed.map,0,.52,0,2.21,1.26,true).rotation.z = pi/2
  const sheet = group(body)
  box(sheet, porcelain,0,0,0,1.23,.035,2.15,.015)
  decal(sheet,feed.map,0,.02,0,2.15,1.23,true).rotation.z = pi/2

  // Orange arch with a working platen and twin guide rails.
  const xx = -.68
  for (const z of [-1.4,1.4]) {
    box(body,copper,xx,1.2,z,1.78,.37,.48,.07)
    box(body,orange,xx,1.88,z,1.62,1.46,.43,.13)
    box(body,iron,xx,1.78,z,1.36,.7,.47,.07)
    for (let i=0;i<6;i++) box(body,ink,xx-.48+i*.19,1.78,z*1.18,.087,.46,.02,.008)
  }
  for (const x of [xx-.56,xx+.56]) drum(body,steel,x,1.96,0,.105,1.17)
  const stamp = group(body,xx,2,0)
  box(stamp,steel,0,0,0,1.54,.26,2.46,.1)
  box(stamp,ink,0,-.16,0,1.42,.12,2.32)
  box(body,copper,xx,2.38,0,2.03,.26,3.26,.09)
  box(body,orange,xx,2.94,0,2.22,1.06,3.49,.21)
  for (const x of [xx-.87,xx+.87]) for(const y of [2.65,3.26]) bolt(x,y,1.736)
  const screen = texture(512,176)
  box(body,ink,xx,2.955,1.737,1.51,.66,.115,.05)
  decal(body,screen.map,xx,2.955,1.798,1.4,.51,false,true)
  const panel = texture(640,256)
  box(body,ink,xx,3.465,.46,1.86,.09,1.09,.045)
  decal(body,panel.map,xx,3.516,.46,1.71,.91,true,true)
  for(let i=0;i<6;i++) box(body,copper,xx+1.11,2.95,.33+i*.15,.018,.55,.086,.008)
  // Pilot lamp, hand wheel and coiled return lead.
  const light = new T.MeshStandardMaterial({ color: green, emissive: green })
  for (const [y,r,h,c] of [[3.52,.34,.14,ink],[3.61,.29,.06,steel],[3.83,.26,.42,light],[4.04,.27,.07,ink]]) {
    drum(body,c,xx-.52,y,-.93,r,h)
  }
  for (let i=0;i<4;i++) drum(body,0x242b27,xx-.52,3.68+.09*i,-.93,.267,.018)
  const wheel = group(body,xx+1.2,2.95,-.73)
  drum(wheel,ink,0,0,0,.41,.26,'x')
  drum(wheel,porcelain,.15,0,0,.32,.11,'x')
  drum(wheel,orange,.21,0,0,.17,.05,'x')
  for (let i=0;i<6;i++) drum(wheel,ink,.212,.235*Math.sin(i*pi/3),.235*Math.cos(i*pi/3),.041,.02,'x')
  cable([[xx+.32,3.41,-.91],[xx+.48,3.96,-1.1],[.48,3.96,-1.39],[1.2,3.28,-1.59],[1.26,1.11,-1.21]],.067,ink)
  drum(body,iron,xx+.32,3.55,-.91,.17,.21)
  // Payment tray. A stack grows only after a new transfer.
  const pile = group(body,3.38,1.22,0)
  box(body,orange,4.24,1.46,0,.18,.67,2.68,.07)
  for (const z of [-1.26,1.26]) box(body,orange,3.54,1.35,z,1.56,.44,.14,.06)
  const stacks = []
  for(let i=0;i<10;i++) {
    const stack = group(pile,0,.071+i*.112,0)
    stack.rotation.y = (i%3-1)*.038
    box(stack,green,0,0,0,1.39,.114,2.28,.03)
    box(stack,mint,0,.008,0,1.4,.085,2.29,.02)
    const print = texture(512,256)
    decal(stack,print.map,0,.061,0,2.28,1.39,true).rotation.z = pi/2
    stacks.push({ stack, print })
  }
  const output = group(body)
  const bill = box(output,mint,0,0,0,1.3,.09,2.22,.03)
  const print = decal(output,note.map,0,.05,0,2.22,1.3,true)
  print.rotation.z = pi/2
  const colors = { paid: '#86fab2', repeat: '#ffd449', short: '#ff875e', conflict: '#ff875e', refused: '#ff875e',
    blocked:'#ff875e', declined:'#ff875e', hold:'#b9bbff' }
  let last, lastRun
  function paint(result,index,t) {
    const event = result.events[index], paid = event.status === 'paid'
    if (lastRun !== result) {
      result.events.filter(item => item.status === 'paid').forEach(({ amount },i) => {
        printNote(stacks[i].print.ctx, amount)
        stacks[i].print.map.needsUpdate = true
      })
      lastRun = result
    }
    if (last !== event) {
      printTicket(feed.ctx,event,false)
      printTicket(receipt.ctx,event,true)
      printNote(note.ctx,event.amount)
      print.material.map = paid ? note.map : receipt.map
      bill.material = material(paid ? mint : porcelain)
      light.color.set(colors[event.status])
      light.emissive.copy(light.color)
      const { ctx } = screen
      ctx.fillStyle = '#172220'
      ctx.fillRect(0,0,512,176)
      const status = labels[event.status].toUpperCase()
      text(ctx,status,256,95,status.length>5?84:120,colors[event.status],true)
      panel.ctx.fillStyle = '#202622'
      panel.ctx.fillRect(0,0,640,256)
      text(panel.ctx, dollars(event.amount),320,109,Math.min(140,960/dollars(event.amount).length),'#dbffb0',true)
      text(panel.ctx, event.key === '_' ? 'NO KEY' : 'KEY ' + event.key,320,210,49,'#fffadb',true)
      for (const item of [feed,note,receipt,screen,panel]) item.map.needsUpdate = true
      last = event
    }
    const stroke = smooth((t-.24)*9) - smooth((t-.43)*9)
    stamp.position.y = 1.99 - stroke*.52
    light.emissiveIntensity = .16 + stroke
    wheel.rotation.x = -(index+t)*pi*2
    belt.map.offset.x = -(t+index)*6
    sheet.position.set(-3.47 + smooth(t/.32)*2.85,1.26+.53*(1-smooth(t/.19)),0)
    sheet.visible = t < .37
    const travel = smooth((t-.4)/.53)
    const prior = event.rows / 2 - Number(paid)
    const lift = smooth((travel-.52)/.35)
    output.position.set(-.65+travel*4.03,1.295 + lift*(prior*.112 + .015) + Math.sin(pi*lift)*.18,0)
    output.rotation.z = Math.sin(pi*lift)*.23
    output.visible = t >= .4 && t < .94
    if (!paid) {
      output.position.y += smooth((t-.72)*4)*1.4
      output.rotation.x = smooth((t-.6)*4)*.87
      output.scale.setScalar(1-smooth((t-.85)/.09))
    } else {
      output.rotation.x = 0
      output.scale.setScalar(1)
    }
    stacks.forEach(({ stack },i) => { stack.visible = i < prior + Number(paid && t>=.94) })
    renderer.render(scene,camera)
  }
  function size() {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    renderer.setSize(w,h,false)
    const width = Math.max(11.5,6.18*w/h)
    camera.left = -width/2
    camera.right = width/2
    camera.top = width/2*h/w
    camera.bottom = -camera.top
    camera.updateProjectionMatrix()
    renderer.render(scene,camera)
  }
  new ResizeObserver(size).observe(canvas)
  size()
  let drag
  canvas.onpointerdown = e => {
    canvas.setPointerCapture(e.pointerId)
    drag = { x: e.clientX, rotation: body.rotation.y }
  }
  canvas.onpointermove = e => {
    if (!drag) return
    body.rotation.y = Math.min(.97, Math.max(-.47, drag.rotation+(e.clientX-drag.x)*.005))
    renderer.render(scene,camera)
  }
  canvas.onpointercancel = () => { drag = null }
  canvas.onpointerup = e => {
    if (drag && Math.abs(drag.x-e.clientX)<5) onTap()
    drag = null
  }
  return paint
}
