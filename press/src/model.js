import * as T from 'three'
import { labels, dollars } from './tape.js'
import { kit, lightBench, plugOf, text, texture, pi, ink, iron, stone, porcelain, orange, copper, green, mint, steel, blue, navy } from './kit.js'

const clamp = t => Math.max(0, Math.min(1, t))
const smooth = t => (t = clamp(t), t * t * (3 - 2 * t))
const mix = (a, b, t) => a + (b - a) * t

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

// Everything on the bench that a visitor can hold lives here. The page decides what it means.
export function makePress(canvas, { onTap, onKey, onPlug, onScrub, onLetGo }) {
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

  const { material, part, group, box, drum, decal, cable, tube, shade } = kit()
  function bolt(x,y,z) {
    drum(body, steel, x,y,z, .065,.035,'z')
    box(body, iron, x,y,z+.02,.082,.017,.009,0).rotation.z = x * 5
  }
  shade(body, .12,.01,.1, 11.1,5.7)
  const floor = part(body, new T.PlaneGeometry(40,40), new T.ShadowMaterial({ opacity: .175, color: 0x743600 }),0,0,0)
  floor.rotation.x = -pi/2
  floor.castShadow = false

  lightBench(scene)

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
  const LENGTH = 8.47, RIBS = 6
  decal(body,belt.map,0,1.185,0,LENGTH,2.48,true)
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
  text(badge.ctx,'FinanceFlow',320,53,66,'#fff5dd')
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
  const glass = decal(body,screen.map,xx,2.955,1.798,1.4,.51,false,true)
  const panel = texture(640,256)
  box(body,ink,xx,3.465,.46,1.86,.09,1.09,.045)
  const readout = decal(body,panel.map,xx,3.516,.46,1.71,.91,true,true)
  // Pilot lamp and coiled return lead.
  const light = new T.MeshStandardMaterial({ color: green, emissive: green })
  for (const [y,r,h,c] of [[3.52,.34,.14,ink],[3.61,.29,.06,steel],[3.83,.26,.42,light],[4.04,.27,.07,ink]]) {
    drum(body,c,xx-.52,y,-.93,r,h)
  }
  for (let i=0;i<4;i++) drum(body,0x242b27,xx-.52,3.68+.09*i,-.93,.267,.018)
  cable(body,[[xx+.32,3.41,-.91],[xx+.48,3.96,-1.1],[.48,3.96,-1.39],[1.2,3.28,-1.59],[1.26,1.11,-1.21]],.067,ink)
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
    stacks.push({ stack, print, here:false, left:1 })
    stack.visible = false
  }
  const output = group(body)
  const bill = box(output,mint,0,0,0,1.3,.09,2.22,.03)
  const print = decal(output,note.map,0,.05,0,2.22,1.3,true)
  print.rotation.z = pi/2
  const colors = { paid: '#86fab2', repeat: '#ffd449', short: '#ff875e', conflict: '#ff875e', refused: '#ff875e',
    blocked:'#ff875e', declined:'#ff875e', hold:'#b9bbff' }
  let last, lastRun, glow = .16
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
      light.emissive.set(colors[event.status])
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
    glow = .16 + stroke
    belt.map.offset.x = -(t+index)*RIBS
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
    const landed = prior + Number(paid && t>=.94)
    stacks.forEach((item,i) => {
      item.here = i < landed
      if (item.here) { item.left = 0; item.stack.visible = true }
    })
    letter(event.key)
    wake()
  }

  // The retry key and the mains plug. Each is in its socket, in the visitor's hand or on the bench.
  const key = group(body), bow = group(key,1.02,0,0)
  drum(key,navy,.02,0,0,.2,.14,'x')
  drum(key,blue,-.2,0,0,.115,1.5,'x')
  for (const [x,h] of [[-.84,.3],[-.58,.22],[-.34,.3]]) box(key,blue,x,-.2,0,.15,h,.13,.02)
  drum(bow,navy,0,0,0,.62,.17,'z')
  drum(bow,blue,0,0,0,.53,.25,'z')
  const face = texture(256,256), front = decal(bow,face.map,0,0,.127,.86,.86)
  front.material.transparent = true
  let shown
  function letter(name) {
    if (shown === name) return
    shown = name
    face.ctx.clearRect(0,0,256,256)
    text(face.ctx, name === '_' ? '' : name, 128,140,210,'#fff5db')
    face.map.needsUpdate = true
  }
  const mouth = new T.Vector3(xx+1.2,2.92,.72)
  drum(body,copper,xx+1.12,mouth.y,mouth.z,.5,.07,'x')
  drum(body,steel,xx+1.16,mouth.y,mouth.z,.37,.07,'x')
  drum(body,ink,xx+1.2,mouth.y,mouth.z,.17,.02,'x')

  const outlet = group(body,-3.75,0,2.95)
  shade(outlet,.05,.015,.05,2.1,1.9)
  box(outlet,ink,0,.12,0,1.36,.24,1.12,.08)
  box(outlet,porcelain,0,.26,0,1.2,.12,.96,.05)
  for (const x of [-.16,.16]) drum(outlet,ink,x,.325,0,.08,.01)
  const plug = plugOf({ group, box, drum }, body)
  let lead
  function trail() {
    lead?.geometry.dispose()
    if (lead) body.remove(lead)
    const top = new T.Vector3(0,.84,0).applyEuler(plug.rotation).add(plug.position)
    const up = new T.Vector3(0,1.5,0).applyEuler(plug.rotation).add(plug.position)
    const slack = clamp((plug.position.y-.33)/2)
    lead = cable(body,[[-4.55,.6,.7],[-5.05,.42,1],[-5.15,mix(.5,.1,slack),1.9],
      [mix(-4.7,(up.x-5.1)/2,slack),mix(1.5,up.y*.6,slack),2.6],up.toArray(),top.toArray()],.06,ink)
  }

  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const euler = (x,y,z) => new T.Euler(x,y,z)
  // `out` is how far it has to come before it counts, along the way it slides.
  const things = {
    key: { object:key, home:mouth, slide:new T.Vector3(1,0,0), out:.95, turn:euler(0,0,0),
      rest:new T.Vector3(.5,.13,2.4), flat:euler(-pi/2,0,.12), live:true, in:true, told:onKey },
    plug: { object:plug, home:new T.Vector3(-3.75,.33,2.95), slide:new T.Vector3(0,1,0), out:.42, turn:euler(0,0,0),
      rest:new T.Vector3(-2.55,.27,3.3), flat:euler(pi/2,0,-1.1), live:true, in:true, told:onPlug }
  }
  let power = 1, wanted = 1
  for (const thing of Object.values(things)) {
    thing.object.position.copy(thing.home)
    thing.script = []
    thing.grip = drum(thing.object,new T.MeshBasicMaterial({ visible:false }),thing === things.key ? .75 : 0,thing === things.key ? 0 : .45,0,.8,1.5,thing === things.key ? 'x' : 'y')
    thing.grip.castShadow = thing.grip.receiveShadow = false
    thing.grip.userData.thing = thing
  }
  trail()

  function go(thing, isIn) {
    if (thing.in === isIn) return
    thing.in = isIn
    if (thing === things.plug) wanted = Number(isIn)
  }
  const put = (thing, at, turn) => { thing.object.position.copy(at); thing.object.rotation.copy(turn) }
  const act = (seconds, move, done) => ({ seconds, move, done, age:0 })
  function turning(thing, to, move) {
    const from = thing.object.quaternion.clone(), end = new T.Quaternion().setFromEuler(to)
    return u => { move(u); thing.object.quaternion.slerpQuaternions(from,end,smooth(u*1.15)) }
  }
  // A real throw: it leaves the hand, falls to its place on the bench and bounces twice.
  function drop(thing) {
    const start = thing.object.position.clone(), end = thing.rest, seconds = .5, g = 22
    const rise = (end.y-start.y+.5*g*seconds*seconds)/seconds
    const fall = turning(thing,thing.flat,u => {
      const t = u*seconds
      thing.object.position.set(mix(start.x,end.x,u),start.y+rise*t-.5*g*t*t,mix(start.z,end.z,u))
    })
    const bounce = height => u => { thing.object.position.set(end.x,end.y+height*4*u*(1-u),end.z) }
    thing.script = [act(seconds,fall),act(.24,bounce(.34)),act(.13,bounce(.07),() => put(thing,end,thing.flat))]
  }
  function slideOut(thing, then) {
    const from = thing.object.position.clone(), to = thing.home.clone().addScaledVector(thing.slide,thing.out*1.4)
    return act(.13,u => { thing.object.position.lerpVectors(from,to,u*u) },then)
  }
  // Back into its socket, with a small push at the end.
  function seat(thing, then) {
    const door = thing.home.clone().addScaledVector(thing.slide,thing.out*1.4)
    const script = []
    if (thing.object.position.distanceTo(thing.home) > thing.out*1.5) {
      const from = thing.object.position.clone(), high = Math.max(from.y,door.y)+.5
      script.push(act(.34,turning(thing,thing.turn,u => {
        const s = smooth(u)
        thing.object.position.set(mix(from.x,door.x,s),mix(mix(from.y,high,s),mix(high,door.y,s),s),mix(from.z,door.z,s))
      })))
    }
    let from
    script.push(act(.12,u => {
      from ??= thing.object.position.clone()
      thing.object.rotation.copy(thing.turn)
      thing.object.position.lerpVectors(from,thing.home,u*u)
    },() => { put(thing,thing.home,thing.turn); then?.() }))
    thing.script = script
  }
  // The page sets a thing without the visitor's hand: a switch on the slip, a link, another experiment.
  function set(name, isIn, animate = true) {
    const thing = things[name]
    if (thing.in === isIn) return
    thing.held = false
    go(thing,isIn)
    if (still.matches || !animate) {
      thing.script = []
      put(thing,isIn ? thing.home : thing.rest,isIn ? thing.turn : thing.flat)
      if (thing === things.plug) { trail(); power = wanted }
    } else if (isIn) seat(thing)
    else thing.script = [slideOut(thing,() => drop(thing))]
    wake()
  }
  // Leaving the page or the run ends whatever was in the air. Each thing lands where it already counts as being.
  function settle() {
    if (drag) canvas.style.cursor = ''
    drag = undefined
    for (const thing of Object.values(things)) {
      thing.script = []
      thing.held = false
      put(thing,thing.in ? thing.home : thing.rest,thing.in ? thing.turn : thing.flat)
    }
    trail()
    wake()
  }
  function nudge() {
    const thing = things.key
    if (still.matches || thing.held || !thing.in || thing.script.length) return
    thing.script = [act(.9,u => { thing.object.position.x = thing.home.x+Math.abs(Math.sin(u*pi*3))*(1-u)*.34 },() => put(thing,thing.home,thing.turn))]
    wake()
  }
  function advance(thing, dt) {
    if (thing.held) {
      const { object } = thing, before = object.position.clone()
      object.position.lerp(thing.aim,1-Math.exp(-dt*34))
      const speed = object.position.clone().sub(before).divideScalar(dt)
      const lean = thing.loose ? Math.max(-.5,Math.min(.5,-speed.x*.045)) : 0
      object.rotation.set(mix(object.rotation.x,thing.loose ? -.25 : 0,.2),0,mix(object.rotation.z,lean,.2))
    } else {
      const step = thing.script[0]
      if (!step) return false
      step.age += dt
      step.move(Math.min(1,step.age/step.seconds))
      if (step.age >= step.seconds) {
        if (thing.script[0] === step) thing.script.shift()
        step.done?.()
      }
    }
    if (thing === things.plug) trail()
    return true
  }

  // One loop. It sleeps whenever nothing on the bench is moving.
  let frame, lastFrame, asked, late = 0
  function wake() {
    if (frame) return
    asked = performance.now()
    frame = requestAnimationFrame(step)
  }
  // Without a graphics chip every frame comes late. Then a smaller picture without cast shadows keeps up with the hand.
  function lighten() {
    scene.traverse(item => { if (item.isLight) item.castShadow = false })
    floor.visible = false
    renderer.setPixelRatio(.6)
  }
  function step(now) {
    frame = undefined
    if (late < 8) {
      late = performance.now()-asked > 50 ? late+1 : 0
      if (late === 8) lighten()
    }
    const dt = Math.min(.05,(now-(lastFrame ?? now-16))/1000)
    let busy = false
    for (const thing of Object.values(things)) busy = advance(thing,dt) || busy
    if (power !== wanted) {
      power = wanted > power ? Math.min(1,power+dt*3) : Math.max(0,power-dt*4)
      busy = true
    }
    for (const lamp of [glass.material,readout.material]) lamp.color.setScalar(.1+.9*power)
    light.emissiveIntensity = glow*power
    light.color.copy(light.emissive).multiplyScalar(.35+.65*power)
    stacks.forEach((item,i) => {
      const { stack } = item
      if (!item.here && stack.visible && item.left < 1) {
        item.left = still.matches ? 1 : Math.min(1,item.left+dt*2.6)
        busy = true
      }
      const u = Math.max(0,item.left*1.5-(9-i)*.05)
      stack.visible = item.here || (stack.visible && item.left < 1)
      stack.position.set(u*u*3.4,.071+i*.112+u*1.3,0)
      stack.rotation.z = -u*.7
      stack.scale.setScalar(Math.max(.01,1-u*.75))
    })
    renderer.render(scene,camera)
    lastFrame = busy ? now : undefined
    if (busy) wake()
  }
  let unit = .01, drag
  function size() {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    renderer.setSize(w,h,false)
    const width = Math.max(11.5,6.18*w/h)
    unit = width/w
    camera.left = -width/2
    camera.right = width/2
    // Slightly above the middle, so the lamp clears the top edge.
    camera.top = width/2*h/w+.14
    camera.bottom = .28-camera.top
    camera.updateProjectionMatrix()
    renderer.render(scene,camera)
  }
  new ResizeObserver(size).observe(canvas)
  size()

  const ray = new T.Raycaster(), spot = new T.Vector2()
  const right = new T.Vector3(1,0,0).applyQuaternion(camera.quaternion), up = new T.Vector3(0,1,0).applyQuaternion(camera.quaternion)
  // How far the belt runs across the screen in one try. A finger on it moves that far too, or it slips.
  const STEP = RIBS*LENGTH/belt.map.repeat.x*right.x
  function under(e) {
    const area = canvas.getBoundingClientRect()
    spot.set((e.clientX-area.left)/area.width*2-1,1-(e.clientY-area.top)/area.height*2)
    ray.setFromCamera(spot,camera)
    const hit = ray.intersectObjects(Object.values(things).filter(thing => thing.live).map(thing => thing.grip))[0]
    return hit?.object.userData.thing
  }
  // A finger on the key or the plug holds it. Anywhere else it can still scroll the page.
  canvas.addEventListener('touchstart',e => { if (under(e.touches[0])) e.preventDefault() },{ passive:false })
  canvas.onpointerdown = e => {
    if (drag || e.button) return
    canvas.setPointerCapture(e.pointerId)
    const thing = under(e)
    drag = { id:e.pointerId, thing, x:e.clientX, y:e.clientY, last:e.clientX, time:e.timeStamp, speed:0, far:0 }
    canvas.style.cursor = 'grabbing'
    if (!thing) return
    thing.script = []
    thing.held = true
    thing.loose = !thing.in
    drag.from = thing.object.position.clone()
    thing.aim = drag.from.clone()
    wake()
  }
  canvas.onpointermove = e => {
    if (!drag) { canvas.style.cursor = under(e) ? 'grab' : 'ew-resize'; return }
    if (e.pointerId !== drag.id) return
    const { thing } = drag, dx = (e.clientX-drag.x)*unit, dy = (drag.y-e.clientY)*unit
    drag.far = Math.max(drag.far,Math.hypot(e.clientX-drag.x,e.clientY-drag.y))
    if (!thing) {
      const moved = (e.clientX-drag.last)*unit, seconds = Math.max(1,e.timeStamp-drag.time)/1000
      drag.last = e.clientX
      drag.time = e.timeStamp
      drag.speed = mix(drag.speed,moved/seconds,.6)
      // Up and down belongs to the page. Only a sideways pull moves the belt.
      const across = Math.abs(e.clientX-drag.x)
      if (!drag.belt && across >= 6 && across > Math.abs(e.clientY-drag.y)) drag.belt = true
      if (drag.belt) onScrub(moved/STEP)
      return
    }
    if (!thing.held) return
    const aim = drag.from.clone().addScaledVector(right,dx).addScaledVector(up,dy)
    const away = aim.clone().sub(thing.home), along = new T.Vector2(right.dot(thing.slide),up.dot(thing.slide))
    const flat = new T.Vector2(away.dot(right),away.dot(up)), reach = flat.dot(along)/along.lengthSq()
    const beside = flat.clone().addScaledVector(along,-reach).length()
    if (thing.loose && reach < thing.out*.75 && reach > -.8 && beside < .6) thing.loose = false
    if (!thing.loose && reach > thing.out) {
      thing.loose = true
      if (thing.in) { go(thing,false); thing.told(false) }
    }
    if (thing.loose) thing.aim.copy(aim)
    else {
      thing.aim.copy(thing.home).addScaledVector(thing.slide,Math.max(0,reach))
      if (!thing.in && reach < thing.out*.25) { go(thing,true); thing.told(true) }
    }
    wake()
  }
  function release(e, cancelled) {
    if (!drag || e.pointerId !== drag.id) return
    const { thing, far, speed, time, belt } = drag
    drag = undefined
    canvas.style.cursor = ''
    if (!thing) {
      if (belt) onLetGo(!cancelled && e.timeStamp-time < 80 ? speed/STEP : 0)
      else if (!cancelled && far < 5) onTap()
      return
    }
    if (!thing.held) return
    thing.held = false
    const tap = !cancelled && far < 5
    // A tap does the whole trip. A half pull goes back where it came from.
    if (tap ? !thing.in : !thing.loose) seat(thing,() => { if (!thing.in) { go(thing,true); thing.told(true) } })
    else if (tap) thing.script = [slideOut(thing,() => { go(thing,false); thing.told(false); drop(thing) })]
    else drop(thing)
    if (still.matches) while (thing.script.length) {
      const [step] = thing.script
      step.move(1)
      if (thing.script[0] === step) thing.script.shift()
      step.done?.()
    }
    wake()
  }
  canvas.onpointercancel = canvas.onlostpointercapture = e => release(e,true)
  canvas.onpointerup = e => release(e,false)
  return { paint, set, settle, nudge, hold:on => { things.key.live = things.plug.live = on } }
}
