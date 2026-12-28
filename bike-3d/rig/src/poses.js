// Starting positions. Travel in mm; lengths in metres from the bottom bracket; angles in degrees.
// lean: + tips the bike to the rider's left. nose: + lifts the front. steer: + turns left.
export const REST = {
  fork: 40, rear: 45, steer: 0, lean: 0, nose: 0, air: 0, post: 165, crank: 0, slope: 0, bank: 0,
  fore: -.25, side: 0, high: .78, chest: 50, curl: 1, twist: 0, tilt: 0, look: 24, turn: 0, elbows: 1.1, kneeL: .3, kneeR: .3, heelL: 8, heelR: 4, hand: 0,
};
const P = (name, view, o) => ({ name, view, ...REST, ...o });
// view: degrees round from the left side, degrees up, how close (1 fits everything in)
export const POSES = [
  P("Rock roll", [8, 3, 1], { fork: 85, rear: 80, steer: 2, slope: 25, crank: 155, fore: .017, high: .84, chest: 72, look: 34, turn: 5, heelL: -28, heelR: -10 }),
  P("Attack", [24, 5, 1], { }),
  P("Full compression", [16, 2, 1], { fork: 168, rear: 170, fore: -.36, high: .56, chest: 56, look: 10, heelL: 14, heelR: 10, elbows: 1.5, kneeL: .5, kneeR: .5 }),
  P("Mid corner", [52, 8, 1], { fork: 105, rear: 110, steer: 9, lean: 40, bank: 24, fore: -.24, side: -.08, high: .76, chest: 46, twist: 10, tilt: -4, look: 18, turn: 34, elbows: 1.5, kneeL: .75, kneeR: .15, crank: 0, heelL: 10, heelR: 6 }),
  P("Manual", [6, 3, 1], { fork: 0, rear: 70, nose: 20, fore: -.74, high: .42, chest: 16, look: 10, heelL: 20, heelR: 16 }),
  P("Nose press", [14, 4, 1], { fork: 150, rear: 10, nose: -30, fore: -.10, high: .76, chest: 68, look: 34, heelL: -14, heelR: -10 }),
  P("Drop", [30, -2, 1], { fork: 0, rear: 0, air: .75, nose: -9, fore: -.30, high: .70, chest: 56, look: 24, heelL: 10, heelR: 6 }),
  P("Whip", [48, -3, 1], { fork: 0, rear: 0, air: .95, lean: -38, steer: -26, nose: 3, fore: -.24, side: -.17, high: .72, chest: 42, twist: -8, look: 18, turn: 14 }),
  P("Tabletop", [40, 6, 1], { fork: 0, rear: 0, air: 1.0, lean: -78, steer: 34, nose: 6, fore: -.20, side: -.35, high: .52, chest: 45, twist: 6, look: 22, turn: 22, kneeL: .1, kneeR: .6 }),
  P("T-bog", [30, 0, 1], { fork: 0, rear: 0, air: 1.05, nose: -34, steer: 62, lean: 10, fore: -.06, high: .78, chest: 48, twist: -20, look: 34, turn: 8, hand: -1, post: 60 }),
  P("Sit and spin", [18, 4, 1], { fork: 28, rear: 48, post: 0, fore: -.265, high: .77, chest: 42, crank: -20, look: 14, elbows: .5, kneeL: .08, kneeR: .08, heelL: 0, heelR: -14 }),
];
