let armed = false;
export function armLoss(lose: boolean) { armed = lose; }
export function takeLoss() {
  const lost = armed;
  armed = false;
  return lost;
}
