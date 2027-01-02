import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { kit, plugOf, text, texture, pi, ink, iron, stone, porcelain, orange, copper, green, mint, steel, blue, navy } from './kit.js'

// Small models for the shelf. tools/pictures.mjs turns them into public/things. The site itself loads only the pictures.
export function buildThing(name, parent) {
  const k = kit(), { part, group, box, drum, decal, cable } = k
  const root = group(parent)
  const paper = (w, h, draw) => { const t = texture(w,h); draw(t.ctx); return t.map }
  const block = (p, color, x, y, z, w, h, d, r) => part(p, new RoundedBoxGeometry(w,h,d,5,r), color, x, y, z)
  const print = (p, map, x, y, z, w, h, top) => { const d = decal(p,map,x,y,z,w,h,top); d.material.transparent = true; return d }

  const make = {
    power() {
      const p = plugOf(k,root)
      p.scale.setScalar(1.9)
      p.position.set(-.55,1.0,.5)
      p.rotation.set(.35,0,2.2)
      cable(root,[[.72,1.98,.93],[1.15,2.3,.9],[1.5,1.7,.5],[1.35,.5,0],[.4,.12,.1],[-.4,.12,.9],[.7,.12,1.5]],.13,ink)
    },
    locks() {
      // Two padlocks, each shut through the other one's shackle.
      const padlock = (color, dark, x, y, z, turn, lean) => {
        const lock = group(root,x,y,z)
        lock.rotation.set(0,turn,lean)
        block(lock,color,0,0,0,1.35,1.15,.62,.13)
        for (const side of [-1,1]) drum(lock,steel,side*.4,.8,0,.115,.56)
        part(lock,new T.TorusGeometry(.4,.115,20,40,pi),steel,0,1.08,0)
        drum(lock,dark,0,.12,.315,.17,.03,'z')
        box(lock,dark,0,-.13,.315,.13,.36,.03,.01)
      }
      padlock(orange,ink,-.62,.62,.15,.5,-.42)
      padlock(blue,ink,.72,.62,-.1,-.35,.42)
    },
    parts() {
      // A payment on a stack of three, with the middle one half out.
      const stack = group(root,-.12,0,0)
      stack.rotation.y = .5
      block(stack,copper,0,.09,0,2.1,.18,1.5,.06)
      block(stack,orange,0,.46,0,1.8,.56,1.2,.1)
      const loose = group(stack,.72,1.04,.12)
      loose.rotation.y = -.16
      block(loose,blue,0,0,0,1.8,.56,1.2,.1)
      drum(loose,steel,.98,0,0,.12,.2,'x')
      const top = group(stack,-.04,1.62,0)
      top.rotation.z = -.05
      block(top,orange,0,0,0,1.8,.56,1.2,.1)
      const note = group(top,-.1,.62,0)
      note.rotation.set(-.12,.12,.05)
      block(note,mint,0,0,0,1.25,.72,.08,.02)
      print(note,paper(320,184,ctx => text(ctx,'$60',160,98,118,'#0b5b3d')),0,0,.045,1.25,.72)
    },
    again() {
      // One big button, tapped twice.
      const g = group(root,0,.02,-.1)
      g.rotation.set(0,.38,0)
      block(g,navy,0,.42,0,2.5,.84,2.3,.18)
      block(g,blue,0,.52,0,2.38,.84,2.18,.16)
      drum(g,porcelain,0,.98,0,1.0,.18)
      drum(g,ink,0,1.08,0,.9,.1)
      drum(g,copper,0,1.22,0,.8,.36)
      part(g,new T.SphereGeometry(.8,48,24,0,2*pi,0,pi/2),orange,0,1.39,0).scale.y = .55
      block(g,porcelain,0,.46,1.15,1.3,.6,.1,.05)
      print(g,paper(416,192,ctx => text(ctx,'2×',208,102,176,'#1c1b16')),0,.46,1.205,1.3,.6)
    },
    tester() {
      const g = group(root,-.1,.06,0)
      g.rotation.set(-.12,.34,0)
      block(g,navy,0,1.12,0,1.75,2.24,.62,.16)
      block(g,blue,0,1.12,.04,1.6,2.08,.6,.13)
      block(g,porcelain,0,1.6,.33,1.36,.86,.06,.05)
      print(g,paper(408,258,ctx => {
        ctx.lineWidth = 30; ctx.lineCap = 'butt'
        for (const [from, to, color] of [[1.16,1.5,'#118057'],[1.52,1.72,'#ffc21a'],[1.74,1.86,'#ff5021']]) {
          ctx.strokeStyle = color; ctx.beginPath(); ctx.arc(204,262,186,from*pi,to*pi); ctx.stroke()
        }
        ctx.strokeStyle = '#1c1b16'; ctx.lineWidth = 11; ctx.lineCap = 'round'
        ctx.beginPath(); ctx.moveTo(204,250); ctx.lineTo(204+176*Math.cos(1.8*pi),250+176*Math.sin(1.8*pi)); ctx.stroke()
        ctx.fillStyle = '#1c1b16'; ctx.beginPath(); ctx.arc(204,250,22,0,2*pi); ctx.fill()
      }),0,1.6,.365,1.36,.86)
      drum(g,ink,0,.74,.38,.3,.16,'z')
      box(g,porcelain,.09,.83,.47,.06,.24,.03,.01)
      for (const [x, color, end] of [[-.5,ink,-1.5],[.5,orange,1.45]]) {
        drum(g,color,x,.3,.37,.12,.14,'z')
        cable(g,[[x,.3,.44],[x*1.1,.12,.95],[end*.85,.1,1.1],[end,.5,.72],[end,1.0,.5]],.055,color)
        drum(g,color,end,1.26,.5,.11,.62)
        drum(g,steel,end,1.72,.5,.035,.34)
      }
    },
    compare() {
      const pig = group(root,0,1.05,0)
      pig.rotation.y = .55
      const skin = new T.MeshStandardMaterial({ color:0xf59ab0, roughness:.45 })
      part(pig,new T.SphereGeometry(1,48,32),skin).scale.set(1.2,.95,.95)
      for (const x of [-.6,.6]) for (const z of [-.42,.42]) drum(pig,skin,x,-.82,z,.2,.42)
      drum(pig,skin,1.2,0,0,.38,.34,'x')
      for (const z of [-.13,.13]) drum(pig,ink,1.375,.02,z,.06,.02,'x')
      for (const z of [-.42,.42]) {
        const ear = part(pig,new T.ConeGeometry(.24,.42,24),skin,.72,.88,z)
        ear.rotation.set(z*.7,0,-.5)
        part(pig,new T.SphereGeometry(.075,16,12),ink,1.02,.32,z*.95)
      }
      box(pig,ink,-.1,.94,0,.7,.05,.14,.02)
      const coin = group(pig,-.1,1.25,0)
      drum(coin,0xffc21a,0,0,0,.46,.1,'z')
      drum(coin,0xffdb5c,0,0,0,.35,.12,'z')
    },
    receipts() {
      // A curl of paper: up the front, over the top and down behind.
      const w = 1.7, points = []
      for (let i=0;i<=40;i++) { const u = i/40; points.push([Math.sin(u*2.1)*.55*u-.2, .06+u*2.3+(u>.8 ? -(u-.8)*(u-.8)*6 : 0), Math.cos(u*2.6)*.75-.1]) }
      const geometry = new T.PlaneGeometry(w,1,1,40), at = geometry.attributes.position
      for (let i=0;i<=40;i++) for (const j of [0,1]) at.setXYZ(i*2+j,(j-.5)*w,points[40-i][1],points[40-i][2])
      geometry.computeVertexNormals()
      const map = paper(340,560,ctx => {
        ctx.fillStyle = '#fffdf3'; ctx.fillRect(0,0,340,560)
        ctx.fillStyle = '#1c1b16'
        for (const [y,a] of [[150,170],[205,120],[260,150],[315,90]]) { ctx.fillRect(34,y,a,18); ctx.fillRect(250,y,56,18) }
        ctx.fillRect(34,385,272,6)
        text(ctx,'$60',170,460,120,'#118057')
      })
      const sheet = part(root,geometry,new T.MeshStandardMaterial({ map, side:T.DoubleSide, roughness:.8 }))
      sheet.rotation.y = .35
    },
    wallets() {
      for (const [color,dark,x,z,turn] of [[orange,copper,-.55,-.35,.5],[green,0x0b5b3d,.6,.5,.22]]) {
        const w = group(root,x,.02,z)
        w.rotation.set(-.16,turn,0)
        block(w,dark,0,.8,-.16,2.05,1.5,.2,.1)
        block(w,mint,.1,1.05,-.02,1.7,1.35,.05,.02)
        block(w,color,0,.72,.14,2.05,1.42,.24,.11)
        block(w,dark,.8,.76,.24,.62,.42,.16,.08)
        drum(w,0xffc21a,.68,.76,.34,.1,.05,'z')
      }
    },
    gateway() {
      for (const y of [.13,2.55]) { drum(root,copper,0,y,0,.95,.24); drum(root,orange,0,y+(y>1?-.14:.14),0,.84,.1) }
      for (let i=0;i<3;i++) { const a = i*2*pi/3+.55; drum(root,steel,Math.sin(a)*.8,1.34,Math.cos(a)*.8,.06,2.2) }
      const profile = [[.02,0],[.6,.02],[.66,.35],[.5,.72],[.1,1.02],[.5,1.32],[.66,1.7],[.6,2.04],[.02,2.06]].map(p => new T.Vector2(...p))
      const glass = part(root,new T.LatheGeometry(new T.SplineCurve(profile).getPoints(60),48),new T.MeshPhysicalMaterial({ color:0xf4fbff, transparent:true, opacity:.34, roughness:.08, side:T.DoubleSide }),0,.31,0)
      glass.castShadow = false
      const sand = new T.MeshStandardMaterial({ color:0xf0a51a, roughness:.9 })
      part(root,new T.ConeGeometry(.52,.72,40),sand,0,.72,0)
      part(root,new T.CylinderGeometry(.35,.07,.36,40),sand,0,1.55,0)
      drum(root,sand,0,1.1,0,.03,.75)
    },
    confirm() {
      const bot = group(root,0,0,0)
      bot.rotation.y = -.1
      block(bot,porcelain,-.2,.52,0,1.25,.95,.95,.22)
      block(bot,porcelain,-.2,1.72,0,1.8,1.25,1.25,.34)
      block(bot,ink,-.2,1.72,.6,1.4,.8,.12,.055)
      for (const x of [-.52,.12]) part(bot,new T.SphereGeometry(.12,20,16),new T.MeshBasicMaterial({ color:0x86fab2 }),x,1.78,.66).scale.set(1,1.35,.4)
      drum(bot,steel,-.2,2.48,0,.05,.4)
      part(bot,new T.SphereGeometry(.15,24,16),orange,-.2,2.76,0)
      for (const x of [-1.14,.74]) drum(bot,orange,x,1.72,0,.24,.16,'x')
      cable(bot,[[.4,.72,.2],[.85,.62,.5],[1.05,.85,.85]],.11,iron)
      const offer = group(bot,1.2,1.15,.95)
      offer.rotation.set(-.15,.05,-.1)
      block(offer,mint,0,0,0,1.25,.78,.06,.02)
      print(offer,paper(320,200,ctx => text(ctx,'$60?',160,106,112,'#0b5b3d')),0,0,.035,1.25,.78)
    },
    fib() {
      // The same robot, caught lying.
      const bot = group(root,-.62,0,-.1)
      bot.rotation.y = .72
      bot.scale.setScalar(.9)
      block(bot,porcelain,0,.52,0,1.25,.95,.95,.22)
      block(bot,porcelain,0,1.72,0,1.8,1.25,1.25,.34)
      block(bot,ink,0,1.72,.6,1.4,.8,.12,.055)
      for (const x of [-.38,.38]) part(bot,new T.SphereGeometry(.12,20,16),new T.MeshBasicMaterial({ color:0x86fab2 }),x,1.9,.66).scale.set(1,1.35,.4)
      drum(bot,steel,0,2.48,0,.05,.4)
      part(bot,new T.SphereGeometry(.15,24,16),orange,0,2.76,0)
      for (const x of [-.94,.94]) drum(bot,orange,x,1.72,0,.24,.16,'x')
      drum(bot,orange,0,1.62,1.75,.15,2.2,'z',.1)
      part(bot,new T.SphereGeometry(.1,20,16),orange,0,1.62,2.85)
      drum(bot,copper,0,1.62,.69,.21,.1,'z')
    },
    session() {
      const g = group(root,0,0,0)
      g.rotation.y = -.35
      box(g,0x8a4a1c,0,.06,0,2.2,.12,1,.03)
      for (const x of [-1,1]) box(g,porcelain,x,1.4,0,.22,2.7,.34,.04)
      box(g,porcelain,0,2.7,0,2.22,.22,.34,.04)
      box(g,ink,0,1.35,-.12,1.8,2.5,.03,0)
      const door = group(g,-.88,0,.1)
      door.rotation.y = -.95
      box(door,orange,.86,1.35,0,1.72,2.44,.14,.03)
      for (const y of [.8,1.95]) box(door,copper,.86,y,.075,1.2,.85,.03,.012)
      part(door,new T.SphereGeometry(.13,24,16),0xffc21a,1.52,1.32,.16)
    },
    month() {
      const g = group(root,0,.02,0)
      g.rotation.set(-.12,.3,0)
      block(g,stone,0,1.15,-.14,2.2,2.2,.22,.08)
      block(g,porcelain,0,1.05,.02,2.1,1.96,.16,.04)
      block(g,orange,0,2.05,.06,2.24,.5,.3,.08)
      for (const x of [-.6,.6]) { const ring = part(g,new T.TorusGeometry(.17,.055,12,30),steel,x,2.3,.06); ring.rotation.y = pi/2 }
      print(g,paper(256,220,ctx => text(ctx,'31',128,122,200,'#1c1b16')),0,.98,.105,1.8,1.5)
      const flap = new T.PlaneGeometry(.75,.75,10,10), at = flap.attributes.position
      for (let i=0;i<at.count;i++) { const x = at.getX(i)+.375, y = .375-at.getY(i), d = Math.max(0,x+y-.62); at.setXYZ(i,x-d*.35,-y+d*.4,d*.6) }
      flap.computeVertexNormals()
      part(g,flap,new T.MeshStandardMaterial({ color:0xfffdf3, side:T.DoubleSide }),.32,.8,.11)
    },
    spending() {
      const g = group(root,0,0,0)
      g.rotation.y = .42
      block(g,orange,0,1,0,2,2,1.05,.04)
      box(g,copper,0,2.0,0,1.86,.02,.92,0)
      for (const z of [-.42,.42]) cable(g,[[-.48,1.95,z],[-.44,2.5,z],[0,2.78,z],[.44,2.5,z],[.48,1.95,z]],.06,ink)
      const note = group(g,.35,2.1,0)
      note.rotation.set(0,.1,-.2)
      block(note,mint,0,0,0,.95,.75,.05,.02)
      print(g,paper(256,256,ctx => text(ctx,'$',128,136,220,'#fff5db')),0,1,.535,1.35,1.35)
    },
    retry() {
      const slip = group(root,-.1,.05,.1)
      slip.rotation.y = .4
      block(slip,porcelain,0,0,0,2.3,.07,1.6,.02)
      print(slip,paper(460,320,ctx => { text(ctx,'$60',120,90,92,'#1c1b16'); ctx.fillStyle = '#1c1b16'; ctx.fillRect(40,170,250,16); ctx.fillRect(40,220,180,16) }),0,.04,0,2.3,1.6,true)
      const pencil = group(root,.45,.95,.05)
      pencil.rotation.set(.42,.2,-.55)
      const hex = (color, r, h, y, top = r) => part(pencil,new T.CylinderGeometry(top,r,h,6),color,0,y,0)
      hex(0x2f62e8,.24,1.7,.35)
      drum(pencil,steel,0,1.29,0,.25,.2)
      drum(pencil,0xf59ab0,0,1.5,0,.24,.26)
      hex(0xf1cf9b,.07,.5,-.75,.24)
      drum(pencil,ink,0,-1.07,0,.01,.16,'y',.075)
    },
    closed() {
      const g = group(root,0,.1,0)
      g.rotation.y = .3
      cable(g,[[-.95,1.6,0],[-.3,2.35,0],[0,2.6,0],[.3,2.35,0],[.95,1.6,0]],.05,ink)
      const sign = group(g,0,1.02,0)
      sign.rotation.z = -.07
      block(sign,copper,0,0,-.05,2.6,1.35,.16,.07)
      block(sign,porcelain,0,0,.03,2.4,1.15,.1,.05)
      print(sign,paper(480,230,ctx => text(ctx,'CLOSED',240,120,104,'#bb3814')),0,0,.085,2.4,1.15)
    },
    pages() {
      for (let i=0;i<3;i++) {
        const g = group(root,-.45+i*.42,.02+i*.02,-.55+i*.5)
        g.rotation.set(-.14,.32,.03-i*.05)
        block(g,i%2 ? stone : porcelain,0,1.15,0,1.75,2.25,.05,.02)
        if (i === 2) print(g,paper(350,450,ctx => { ctx.fillStyle = '#1c1b16'; for (let n=0;n<5;n++) { ctx.fillRect(36,60+n*76,150,20); ctx.fillStyle = n === 2 ? '#ff5021' : '#118057'; ctx.fillRect(250,60+n*76,64,20); ctx.fillStyle = '#1c1b16' } }),0,1.15,.03,1.75,2.25)
      }
    },
    cache() {
      const g = group(root,0,.02,0)
      g.rotation.set(-.16,.32,-.07)
      block(g,porcelain,0,1.2,0,2.1,2.4,.1,.04)
      print(g,paper(360,340,ctx => {
        ctx.fillStyle = '#1c1b16'; ctx.fillRect(0,0,360,340)
        text(ctx,'$500',180,105,104,'#8de3ab')
        ctx.fillStyle = '#ff5021'
        for (const [i,h] of [60,95,45,120,80].entries()) ctx.fillRect(46+i*56,310-h,38,h)
      }),0,1.38,.055,1.8,1.7)
    }
  }
  make[name]()
  return root
}
export const things = ['power','again','locks','tester','parts','compare','receipts','wallets','gateway','fib','confirm','session','month','spending','retry','closed','pages','cache']
