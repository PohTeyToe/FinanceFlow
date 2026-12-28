import tugSvg from '../art/tug.svg?raw';
import westSvg from '../art/west.svg?raw';
import eastSvg from '../art/east.svg?raw';

/* The harbour's own drawings in one set of printing inks. Red belongs to the crate and yellow to the light. */
export const ink = {
  red: '#e8432b', darkRed: '#a92a1d', cream: '#f6efdb', night: '#0a2333', light: '#ffdc63', pale: '#fff6c9',
  sky: '#1b4a60', wall: '#0f3145', edge: '#6fa3a3', shade: '#1d5368', glint: '#2c6677', mist: '#d3e2d8', dim: '#7fabab', foam: '#b9d3c9',
  brick: '#c1301c', coral: '#e08a5b', amber: '#f0b04a',
};
const inks = ['#0a2333', '#123a50', '#1d5368', '#35727f', '#6fa3a3', '#b9d3c9', '#f6efdb'];
const cuts = [.1, .2, .31, .46, .62, .8];
function printed(hex: string) {
  const pairs = hex.length === 4 ? [...hex.slice(1)].map(c => c + c) : hex.slice(1).match(/../g)!;
  const [r, g, b] = pairs.map(c => parseInt(c, 16) / 255);
  const light = .3 * r + .59 * g + .11 * b;
  return inks[cuts.filter(cut => light > cut).length];
}
type Dyes = Record<string, string>;
const print = (svg: string, dyes: Dyes = {}) => svg.replace(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi, hex => dyes[hex.toLowerCase()] ?? printed(hex));
// A few warm dyes on the night: a teal tug with amber trim, clay roofs, somebody home behind the windows.
const boat: Dyes = { '#fb5030': '#2fa197', '#c82c21': '#1f7c76', '#f04c27': '#f0b04a', '#863434': '#a8691f', '#f9512e': '#f0b04a', '#ff5634': '#f0b04a', '#ff5a2e': '#e08a5b', '#b83d24': '#f0b04a' };
const homes: Dyes = { '#a93e29': '#a4583c', '#d55633': '#cf7a4e', '#1c4857': '#ffcf6b', '#ed5337': '#e08a5b', '#eb5430': '#cf7a4e', '#af3e2a': '#a4583c', '#f25133': '#cf7a4e',
  '#103750': '#ffcf6b', '#ffad5f': '#e9b678', '#ffa451': '#e9b678', '#ee6039': '#d98d63', '#227565': '#2a7a6c' };
const party: Dyes = { ...homes, '#1c4857': '#fff3b8', '#ffad5f': '#ffd08e', '#ffa451': '#ffd08e', '#ee6039': '#f3a679', '#ffe7b2': '#fff6dc', '#ffd99a': '#fff6dc', '#ffdf9e': '#fff6dc' };
const flags = Array.from({ length: 11 }, (_, i) => { const x = 40 + i * 21, y = 176 + Math.sin(i / 10 * Math.PI) * 17 + i * 5.4;
  return `<path d="M${x} ${y}h15l-7.5 17z" fill="${['#f0b04a', '#e08a5b', '#f6efdb'][i % 3]}"/>`; }).join('');

const file = (box: string, w: number, h: number, body: string) => 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="${w}" height="${h}" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`);
const defs = (svg: string) => svg.match(/<defs>[\s\S]*?<\/defs>/)![0];
const group = (svg: string, name: string) => defs(svg) + svg.slice(svg.indexOf(`<g class="${name}">`), svg.lastIndexOf('</g>') + 4);

/** The tug without its banknote, steam, wake and reflections. */
function tugBody() {
  const from = tugSvg.indexOf('<g id="float"');
  return defs(tugSvg) + tugSvg.slice(from, tugSvg.indexOf('<path class="wake"'))
    .replace(/<g class="steam"[\s\S]*?<\/g>/, '').replace(/<!-- Cargo -->[\s\S]*?<!-- Painted/, '<!-- Painted');
}
// The same tug from the front and from behind, for when it turns. Drawn on the side view's heights, centred on 0.
const line = 'stroke="#102f44" stroke-width="4.5"';
const hull = `<g ${line}><path d="M-80 288Q0 262 80 288L64 356Q0 392-64 356Z" fill="#fb5030"/>
  <path d="M-73 318Q0 298 73 318l-3 13Q0 311-70 331z" fill="#ffe9bb" stroke="none"/><path d="M-70 338Q0 320 70 338l-6 20Q0 390-64 358z" fill="#0e3249"/>
  <path d="M-82 288Q0 262 82 288" fill="none" stroke-width="14"/></g>`;
const fender = '<g stroke="#0c263c"><circle cx="0" cy="324" r="19" stroke-width="4" fill="#25394b"/><circle cx="0" cy="324" r="8" stroke-width="4" fill="#b83d24"/></g>';
const house = `<g ${line}><path d="M-58 303l5-52H53l5 52z" fill="#fff3d3"/><path d="M-54 248H54" stroke-width="9"/><path d="M-46 251l-5-50H51l-5 50z" fill="#fff6dc"/><path d="M-58 195H58v12H-58z" fill="#f9512e"/>`;
const bow = house + '<path fill="#225470" stroke-width="3" d="M-42 215h24v24h-22zm30 0h24v24h-24zm54 0H18v24h22z"/><path d="M0 195V102" fill="none" stroke-width="4"/><circle cx="0" cy="101" r="6" fill="#ffb335" stroke-width="3"/></g>';
const stern = house + `<path d="M0 195V102" fill="none" stroke-width="4"/><circle cx="0" cy="101" r="6" fill="#ffb335" stroke-width="3"/>
  <path d="M-24 292l6-100h36l6 100z" fill="#f04c27"/><path d="M-21 233h42l3 25h-48z" fill="#fff3d3" stroke="none"/><rect x="-23" y="184" width="46" height="20" rx="5" fill="#123449"/></g>`;

const load = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = reject;
  image.src = src;
});
export const tugPicture = () => file('380 90 450 300', 450, 300, print(tugBody(), boat));

export type Art = Record<'tug' | 'cape' | 'town' | 'party' | 'hull' | 'bow' | 'stern', HTMLImageElement>;
export async function loadArt(scale: number): Promise<Art> {
  const s = Math.max(1, scale);
  const [tug, cape, town, partyTown, hullEnd, bowEnd, sternEnd] = await Promise.all([
    load(file('380 90 450 300', 450 * s, 300 * s, print(tugBody(), boat))),
    load(file('1036 0 404 360', 404 * s, 360 * s, print(group(eastSvg, 'cape'), homes))),
    load(file('0 60 330 280', 330 * s, 280 * s, print(group(westSvg, 'town'), homes))),
    load(file('0 60 330 280', 330 * s, 280 * s, print(group(westSvg, 'town'), party) + flags)),
    ...[hull + fender, bow, stern].map(part => load(file('-90 90 180 300', 180 * s, 300 * s, print(part, boat)))),
  ]);
  return { tug, cape, town, party: partyTown, hull: hullEnd, bow: bowEnd, stern: sternEnd };
}
