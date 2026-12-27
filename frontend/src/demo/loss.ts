let armed = false;
export function armLoss() { armed = true; }
export function takeLoss() {
  const lost = armed;
  armed = false;
  return lost;
}
