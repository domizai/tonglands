import { Box3, Vector3 } from "three";
import { expect, test } from "vitest";
import { Beast, chosen, designs } from "./beasts";
import { Creature } from "./creature";

const { deer, wolves } = designs();

test("there are several of each to choose from, all of them smaller than an agent", () => {
  expect([deer.length, wolves.length]).toEqual([5, 6]);
  const agent = new Creature();
  agent.update(1);
  const tall = new Box3().setFromObject(agent.group, true).getSize(new Vector3()).y;
  for (const d of [...deer, ...wolves]) {
    const b = new Beast(d);
    for (let t = 0; t < 1; t += 0.05) b.update(t, 0.05);
    const box = new Box3().setFromObject(b.group, true);
    expect(d.size * 2).toBeLessThan(tall * 0.85);
    expect(box.max.y).toBeLessThan(tall * 1.15); // with its ears
    expect(box.min.y).toBeGreaterThan(-0.18); // the tips of its fur
  }
});

test("the wolf that lives in the world is the furry one that is all mouth", () => {
  expect([chosen().deer.name, chosen().wolf.name]).toEqual(["Very tall", "Furry maw"]);
  expect(chosen().wolf.maw).toBeDefined();
});

test("rolling, it goes as far as its ball turns, and sits up again with its face in front", () => {
  const b = new Beast(wolves[0]);
  const ball = b.group.children[0];
  b.speed = 1;
  let t = 0;
  for (; t < 2; t += 0.02) b.update(t, 0.02);
  expect(ball.rotation.x).toBeCloseTo(2 / wolves[0].size, 0);
  b.speed = 0;
  for (; t < 5; t += 0.02) b.update(t, 0.02);
  const over = ball.rotation.x / (Math.PI * 2);
  expect(Math.round(over) - over).toBeGreaterThan(0.02); // leaning back a little
  expect(Math.round(over) - over).toBeLessThan(0.08);
});

test("boxes tumble: they stand on an edge higher than they lie on a side, the tall ones most, and never sink into the ground", () => {
  const run = (d: (typeof deer)[number]) => {
    const b = new Beast(d);
    const ball = b.group.children[0];
    b.speed = 0.6;
    const heights: number[] = [];
    let lowest = Infinity;
    for (let t = 0; t < 3; t += 0.02) {
      b.update(t, 0.02);
      b.group.updateMatrixWorld(true);
      heights.push(ball.position.y / d.size);
      lowest = Math.min(lowest, new Box3().setFromObject(ball.children[0], true).min.y);
    }
    return { bob: Math.max(...heights) - Math.min(...heights), lowest };
  };
  const [soft, , veryTall] = deer.map(run);
  expect(soft.bob).toBeGreaterThan(0.12); // its edges are round
  expect(veryTall.bob).toBeGreaterThan(soft.bob * 2);
  expect(Math.min(soft.lowest, veryTall.lowest)).toBeGreaterThan(-0.03);
});
