import '@fontsource-variable/dm-sans/index.css'
import * as T from 'three'
import { kit, lightBench } from '../src/kit.js'
import { buildThing, things } from '../src/things.js'
import { makePress } from '../src/model.js'
import { burst, run } from '../src/tape.js'
import { settle } from '../engine/target/machine.js'

const SIZE = 320
const renderer = new T.WebGLRenderer({ antialias:true, alpha:true, preserveDrawingBuffer:true })
renderer.setPixelRatio(1)
renderer.setSize(SIZE*2,SIZE*2)
renderer.shadowMap.enabled = true
renderer.shadowMap.type = T.PCFSoftShadowMap

function shoot(name) {
  const scene = new T.Scene(), camera = new T.OrthographicCamera(-2.1,2.1,2.1,-2.1,.1,60)
  camera.position.set(6,8.3,15.5)
  camera.lookAt(0,0,0)
  lightBench(scene,3)
  const bench = new T.Group(), { shade, part } = kit()
  bench.position.y = -1.32
  scene.add(bench)
  shade(bench,.12,.005,.1,3.7,3)
  const floor = part(bench,new T.PlaneGeometry(9,9),new T.ShadowMaterial({ opacity:.2, color:0x743600 }))
  floor.rotation.x = -Math.PI/2
  floor.castShadow = false
  buildThing(name,bench)
  renderer.render(scene,camera)
  const small = document.createElement('canvas')
  small.width = small.height = SIZE
  const ctx = small.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(renderer.domElement,0,0,SIZE,SIZE)
  // The bench shadow runs past the frame, so it fades out before the edge.
  const edge = ctx.createLinearGradient(0,0,SIZE,0)
  for (const [at, alpha] of [[0,0],[.07,1],[.9,1],[1,0]]) edge.addColorStop(at,'rgba(0,0,0,'+alpha+')')
  ctx.globalCompositeOperation = 'destination-in'
  ctx.fillStyle = edge
  ctx.fillRect(0,0,SIZE,SIZE)
  return small.toDataURL('image/webp',.88)
}
window.pictures = () => Object.fromEntries(things.map(name => [name,shoot(name)]))

const result = run(settle,burst({ amount:6000, count:6, reuse:false }))
document.querySelector('h1').textContent = '6 tries. 6 payments.'
const press = makePress(document.querySelector('canvas'),{})
press.set('key',false,false)
press.paint(result,5,1)
await document.fonts.ready
window.ready = true
