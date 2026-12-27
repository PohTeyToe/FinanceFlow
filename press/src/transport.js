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

export function transport() {
  const timeline = $('.timeline')
  const play = $('#play')
  const canvas = $('#model')
  let paint, result, index, phase, lastTime, frame
  let paused = motion.matches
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
  }
  function advance(time) {
    if (lastTime && time - lastTime < 1000/40) {
      frame = requestAnimationFrame(advance)
      return
    }
    const delta = Math.min(100, time - (lastTime || time)) / 1600
    lastTime = time
    if (phase < .34 && phase + delta >= .34) tick(result.events[index].status)
    phase += delta
    if (phase >= 1) {
      phase = 0
      index = (index+1) % result.events.length
    }
    draw()
    frame = requestAnimationFrame(advance)
  }
  function sync() {
    cancelAnimationFrame(frame)
    play.ariaLabel = play.title = paused ? 'Play' : 'Pause'
    play.innerHTML = icon(paused ? 'M4 2 22 12 4 22Z' : 'M3 2H10V22H3ZM14 2H21V22H14Z')
    lastTime = 0
    if ($('main').hidden || !result) return
    if (!paused && paint && !document.hidden && !$('#details').open) frame = requestAnimationFrame(advance)
    draw()
  }
  function seek(i) {
    index = i
    phase = .73
    paused = true
    sync()
  }
  function update(next, focus) {
    result = next
    index = Math.min(focus ?? 0, result.events.length - 1)
    phase = paused ? .73 : .55
    timeline.replaceChildren(...result.events.map((event,i) => {
      const step = document.createElement('button')
      step.title = step.ariaLabel = 'Attempt ' + (i+1) + ', ' + labels[event.status] + ', ' + dollars(event.amount)
      step.onclick = () => seek(i)
      return step
    }))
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
  play.onclick = () => { paused = !paused; sync() }
  motion.onchange = () => { paused = motion.matches; sync() }
  document.addEventListener('visibilitychange',sync)
  $('#details').addEventListener('close',sync)
  function fallback() {
    canvas.hidden = true
    paint = flatView
    sync()
  }
  canvas.addEventListener('webglcontextlost', fallback)
  import('./model.js').then(({ makePress }) => {
    paint = makePress(canvas, () => seek((index+1)%result.events.length))
    sync()
  }).catch(fallback)
  return { update, sync, seek }
}
