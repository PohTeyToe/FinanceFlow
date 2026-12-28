import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

// Parts shared by the machine and the pictures of the things on its shelf.
export const pi = Math.PI
export const ink = 0x222425, iron = 0x444846, stone = 0xd0cabe, porcelain = 0xfff5db
export const orange = 0xff5021, copper = 0xbb3814, green = 0x118057, mint = 0x8de3ab
export const steel = 0x9c9d99, blue = 0x2f62e8, navy = 0x1c3d9c

export function texture(w, h) {
  const surface = document.createElement('canvas')
  surface.width = w
  surface.height = h
  const ctx = surface.getContext('2d')
  const map = new T.CanvasTexture(surface)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return { ctx, map }
}

export function text(ctx, value, x, y, size, color, mono = false) {
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = 'bold ' + size + 'px ' + (mono ? 'monospace' : 'Arial, sans-serif')
  ctx.fillText(value, x, y)
}

export function kit() {
  const materials = new Map(), geometries = new Map()
  const material = color => {
    if (color.isMaterial) return color
    if (!materials.has(color)) materials.set(color, new T.MeshStandardMaterial({
      color, roughness: color === steel ? .27 : .63, metalness: color === steel ? .38 : .04
    }))
    return materials.get(color)
  }
  const cached = (key, make) => {
    if (!geometries.has(key)) geometries.set(key, make())
    return geometries.get(key)
  }
  function part(parent, geometry, color, x = 0, y = 0, z = 0) {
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
    return part(p, cached([w,h,d,r].join(','), () => r ? new RoundedBoxGeometry(w,h,d,2,r) : new T.BoxGeometry(w,h,d)), c, x, y, z)
  }
  function drum(p, c, x, y, z, r, h, axis = 'y', top = r) {
    const mesh = part(p, cached(['d',r,h,top].join(','), () => new T.CylinderGeometry(top,r,h,36)), c, x, y, z)
    if (axis === 'x') mesh.rotation.z = pi / 2
    if (axis === 'z') mesh.rotation.x = pi / 2
    return mesh
  }
  function decal(parent, map, x, y, z, w, h, top = false, glow = false) {
    const mat = glow ? new T.MeshBasicMaterial({ map }) : new T.MeshStandardMaterial({ map, roughness:.7 })
    const label = part(parent, new T.PlaneGeometry(w,h), mat, x,y,z)
    label.castShadow = false
    if (top) label.rotation.x = -pi / 2
    return label
  }
  const tube = (points, radius, steps = 42) =>
    new T.TubeGeometry(new T.CatmullRomCurve3(points.map(v => new T.Vector3(...v))), steps, radius, 10, false)
  const cable = (parent, points, radius, color) => part(parent, tube(points, radius), color)

  // Soft contact under anything that stands on the bench.
  const soft = texture(256,256)
  const fade = soft.ctx.createRadialGradient(128,128,0,128,128,128)
  fade.addColorStop(0,'rgba(70,25,1,.72)')
  fade.addColorStop(.7,'rgba(86,34,0,.23)')
  fade.addColorStop(1,'rgba(125,55,0,0)')
  soft.ctx.fillStyle = fade
  soft.ctx.fillRect(0,0,256,256)
  function shade(p,x,y,z,w,d,opacity = 1) {
    const mesh = part(p, new T.PlaneGeometry(w,d), new T.MeshBasicMaterial({
      map: soft.map, transparent: true, depthWrite: false, opacity
    }), x,y,z)
    mesh.rotation.x = -pi/2
    mesh.castShadow = mesh.receiveShadow = false
    return mesh
  }
  return { material, part, group, box, drum, decal, cable, tube, shade }
}

export function lightBench(scene, reach = 7) {
  const sun = new T.DirectionalLight(0xfff6eb, 2.65)
  sun.position.set(-4, 12, 6)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 25 })
  sun.shadow.mapSize.set(1536,1536)
  sun.shadow.normalBias = .012
  sun.shadow.bias = -.00025
  const rim = new T.DirectionalLight(0xffe5c2, 1.1)
  rim.position.set(4,5,-6)
  scene.add(new T.HemisphereLight(0xfffcf4,0xc79c67,1.68), sun, rim)
}

export function plugOf({ group, box, drum }, parent) {
  const g = group(parent)
  box(g, ink, 0,.42,0, .62,.56,.5,.13)
  drum(g, iron, 0,.76,0, .17,.18,'y',.12)
  for (const x of [-.16,.16]) drum(g, steel, x,.02,0, .055,.36)
  return g
}
