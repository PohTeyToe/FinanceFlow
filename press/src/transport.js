import { dollars, labels } from './tape.js'

const $ = q => document.querySelector(q)
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const icon = path => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg>'
let audio
function tick(status) {
  if (!audio || $('#sound').ariaPressed !== 'true') return
  const osc = audio.createOscillator()
  const gain = audio.createGain()
  const time = audio.currentTime
  osc.type = 'sine'
  osc.frequency.value = { paid: 880, repeat: 440, conflict: 160, short: 110, refused: 110, hold:550 }[status] ?? 180
  gain.gain.setValueAtTime(.085, time)
  gain.gain.exponentialRampToValueAtTime(.0001, time+.18)
  osc.connect(gain).connect(audio.destination)
  osc.start()
  osc.stop(time+.2)
}

function flatView(result,index,t) {
  const event = result.events[index]
  const still = $('#still')
  if (still.dataset.id !== String(index) || still.result !== result) {
    still.hidden = false
    still.result = result
    still.dataset.id = index
    still.innerHTML = `<span class="slip">${dollars(event.amount)}</span>
      <div class="flat-machine"><strong>${labels[event.status]}</strong></div>
      <b>${dollars(event.till)}</b>`
  }
  still.style.setProperty('--x', (4 + 53 * t)+'%')
}

const PACE = 1100

// `hands` says what the key and the plug mean on this page, and hears the till while a run plays.
export function transport({ onKey, onPlug, onTill }) {
  const timeline = $('.timeline')
  const play = $('#play')
  const canvas = $('#model')
  let press, paint, result, index, phase, lastTime, frame, glide = 0, pace = PACE
  let playing = false, touched = false, keyIn = true, plugged = true
  // The visitor stopped the press, so an edit shows its result without starting it again.
  let held = motion.matches
  const count = () => result.events.length
  function draw() {
    if (!result) return
    paint?.(result,index,phase)
    for (const [i, button] of [...timeline.children].entries()) {
      button.style.setProperty('--progress', i === index ? phase : Number(i < index))
      if (i === index) button.setAttribute('aria-current','step')
      else button.removeAttribute('aria-current')
    }
    const label = (index+1)+' · '+labels[result.events[index].status]
    if ($('#now').textContent !== label) $('#now').textContent = label
    // The total climbs with the pile when the key comes out. At rest it's always the whole run.
    onTill(playing && pace < PACE ? result.events[phase >= .4 ? index : index-1]?.till ?? 0 : null)
  }
  // Moves the run by whole tries. Returns false once it hits the end it was heading for.
  function move(by) {
    const before = index+phase, at = Math.max(0,Math.min(count(),before+by))
    index = Math.min(count()-1,Math.floor(at))
    phase = at-index
    if (Math.floor(at-.34) > Math.floor(before-.34)) tick(result.events[index].status)
    return by < 0 ? at > 0 : at < count()
  }
  function advance(time) {
    const delta = Math.min(pace < PACE ? 1000 : 100, time-(lastTime ?? time))
    lastTime = time
    if (glide) {
      glide *= Math.exp(-delta/260)
      if (!move(glide*delta/1000) || Math.abs(glide) < .05) glide = 0
    } else if (playing) {
      const before = index+phase
      playing = move(delta/pace)
      // The first copy is out, so the key has just done its job. Point at it.
      if (before < 2 && index+phase >= 2 && !touched && keyIn && result.events[0].key !== '_') press?.nudge()
    }
    if (playing || glide) { draw(); frame = requestAnimationFrame(advance) } else sync()
  }
  function sync() {
    cancelAnimationFrame(frame)
    play.ariaLabel = play.title = playing ? 'Pause' : 'Play'
    play.innerHTML = icon(playing ? 'M3 2H10V22H3ZM14 2H21V22H14Z' : 'M4 2 22 12 4 22Z')
    lastTime = undefined
    if ($('main').hidden || !result) return
    if ((playing || glide) && paint && !document.hidden && !$('#details').open) frame = requestAnimationFrame(advance)
    draw()
  }
  function start(speed = PACE) {
    pace = speed
    index = phase = glide = 0
    held = false
    playing = true
    sync()
  }
  function seek(i) {
    index = i
    phase = .73
    glide = 0
    held = true
    playing = false
    sync()
  }
  // `rerun` plays the whole run at once, fast: the key just came out, so show what that did.
  function update(next, focus, rerun) {
    result = next
    timeline.replaceChildren(...result.events.map((event,i) => {
      const step = document.createElement('button')
      step.title = step.ariaLabel = 'Attempt ' + (i+1) + ', ' + labels[event.status] + ', ' + dollars(event.amount)
      step.onclick = () => seek(i)
      return step
    }))
    if (rerun && !motion.matches) return start(Math.max(280,Math.min(PACE-1,2600/count())))
    pace = PACE
    // A press that isn't running shows the whole run, or the one try being edited.
    index = Math.min(focus ?? (held ? count()-1 : 0), count()-1)
    phase = !held ? 0 : focus === undefined ? 1 : .73
    glide = 0
    playing = !held
    sync()
  }
  function sound(on) {
    $('#sound').ariaPressed = String(on)
    $('#sound').innerHTML = icon('M4 9H7L12 5V19L7 15H4Z ' + (on
      ? 'M16 8Q19 12 16 16M19 5Q25 12 19 19' : 'M16 10L21 15M16 15L21 10'))
  }
  sound(false)
  $('#sound').onclick = () => {
    audio ??= new AudioContext()
    audio.resume()
    sound($('#sound').ariaPressed !== 'true')
    tick(result.events[index].status)
  }
  play.onclick = () => {
    if (!playing && index+phase >= count()) return start()
    playing = !playing
    held = !playing
    pace = PACE
    glide = 0
    sync()
  }
  motion.onchange = () => { held = motion.matches; if (held) playing = false; sync() }
  document.addEventListener('visibilitychange',sync)
  $('#details').addEventListener('close',sync)
  function fallback() {
    canvas.hidden = true
    press = undefined
    paint = flatView
    sync()
  }
  canvas.addEventListener('webglcontextlost', fallback)
  // Set from the slip or a link. A key the visitor just pulled is already where it belongs.
  function pose(key, plug, animate) {
    keyIn = key
    plugged = plug
    press?.set('key',key,animate)
    press?.set('plug',plug,animate)
  }
  const settle = () => press?.settle()
  function hold(on) { hands = on; press?.hold(on) }
  let hands = true
  import('./model.js').then(({ makePress }) => {
    press = makePress(canvas, {
      onTap: () => seek((index+1)%count()),
      onKey: isIn => { touched = true; keyIn = isIn; onKey(isIn) },
      onPlug: isIn => {
        plugged = isIn
        if (!isIn) {
          playing = false
          glide = 0
          sync()
        }
        onPlug(isIn)
      },
      onScrub: by => { touched = held = true; playing = false; glide = 0; move(by); sync() },
      onLetGo: speed => { glide = motion.matches ? 0 : speed; sync() }
    })
    paint = press.paint
    press.hold(hands)
    pose(keyIn,plugged,false)
    sync()
  }).catch(error => { console.error(error); fallback() })
  return { update, sync, seek, pose, settle, hold }
}
