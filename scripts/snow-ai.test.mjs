import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CAT_COUNT,
  CatSimulation,
  HERD_RADIUS,
  SUMMON_STOP_DISTANCE,
} from '../src/lib/snow-scene/cat-ai.ts';
import { COURTYARD_OBSTACLES } from '../src/lib/snow-scene/props.ts';
import { ARENA_RADIUS, getSnowHeight, getSnowNormal } from '../src/lib/snow-scene/terrain.ts';

const IDLE_POINTER = { active: false, x: 0, z: 0, vx: 0, vz: 0 };

test('terrain getSnowHeight and getSnowNormal return finite, smooth, normalized values across arena', () => {
  for (let x = -ARENA_RADIUS; x <= ARENA_RADIUS; x += 1.5) {
    for (let z = -ARENA_RADIUS; z <= ARENA_RADIUS; z += 1.5) {
      const h = getSnowHeight(x, z);
      assert.equal(Number.isFinite(h), true, `Height at (${x}, ${z}) must be finite`);

      const n = getSnowNormal(x, z);
      assert.equal(Number.isFinite(n.x) && Number.isFinite(n.y) && Number.isFinite(n.z), true);
      const len = Math.hypot(n.x, n.y, n.z);
      assert.ok(
        Math.abs(len - 1) < 1e-5,
        `Normal at (${x}, ${z}) should be unit length, got ${len}`,
      );
      assert.ok(n.y > 0.75, `Snow slope should stay gentle and upward, got ny=${n.y}`);

      // Verify local smoothness: small step produces small height delta
      const hNeighbor = getSnowHeight(x + 0.05, z);
      assert.ok(
        Math.abs(hNeighbor - h) < 0.08,
        `Heightfield should be smooth at (${x}, ${z}), delta=${Math.abs(hNeighbor - h)}`,
      );
    }
  }

  // Back perimeter bank (-Z) should rise softly higher than central clearing
  assert.ok(
    getSnowHeight(0, -ARENA_RADIUS) > getSnowHeight(0, 0) + 0.3,
    'Back perimeter bank should nestle higher than the central clearing',
  );
});

test('5 cats initialize with unique traits, stay strictly within ARENA_RADIUS and produce zero NaNs over 1500 steps', () => {
  const sim = new CatSimulation({ seed: 42 });
  assert.equal(sim.cats.length, CAT_COUNT);
  assert.equal(sim.cats.length, 5);

  const uniqueNames = new Set(sim.cats.map((c) => c.trait.name));
  const uniqueScales = new Set(sim.cats.map((c) => c.trait.scale));
  const uniqueVariants = new Set(sim.cats.map((c) => c.trait.variant));
  assert.equal(uniqueNames.size, 5, 'Each cat should have a distinct name');
  assert.equal(uniqueScales.size, 5, 'Each cat should have an individualized scale');
  assert.equal(uniqueVariants.size, 5, 'Each cat should have a distinct visual variant');

  const oddEyeCat = sim.cats.find((c) => c.trait.variant === 'oddeye');
  assert.ok(oddEyeCat, 'Odd-eyed cat variant must exist');
  assert.notEqual(
    oddEyeCat.trait.leftEyeColorHex,
    oddEyeCat.trait.rightEyeColorHex,
    'Odd-eyed cat must have distinct left and right eye colors',
  );
  assert.equal(
    sim.cats.some((c) => c.state === 'sit'),
    true,
    'Initial courtyard placement should include a neatly sitting cat',
  );
  assert.equal(
    sim.cats.some((c) => c.state === 'loaf'),
    true,
    'Initial courtyard placement should include a cozy loafing cat',
  );

  for (const cat of sim.cats) {
    assert.ok(cat.trait.scale >= 0.9 && cat.trait.scale <= 1.08);
    assert.ok(Math.hypot(cat.x, cat.z) < ARENA_RADIUS);
  }

  let totalStepsEmitted = 0;
  for (let stepIdx = 0; stepIdx < 1500; stepIdx++) {
    // Alternate between daylight and moonlit night partway through
    const darkMix = stepIdx > 750 ? 1 : 0;
    const events = sim.step(1 / 60, IDLE_POINTER, darkMix);
    totalStepsEmitted += events.length;

    for (const cat of sim.cats) {
      assert.equal(Number.isFinite(cat.x), true, `cat ${cat.id} x became NaN at step ${stepIdx}`);
      assert.equal(Number.isFinite(cat.z), true, `cat ${cat.id} z became NaN at step ${stepIdx}`);
      assert.equal(Number.isFinite(cat.vx), true, `cat ${cat.id} vx became NaN at step ${stepIdx}`);
      assert.equal(Number.isFinite(cat.vz), true, `cat ${cat.id} vz became NaN at step ${stepIdx}`);
      assert.equal(Number.isFinite(cat.angle), true, `cat ${cat.id} angle became NaN`);
      assert.equal(Number.isFinite(cat.sitBlend), true, `cat ${cat.id} sitBlend became NaN`);
      assert.equal(Number.isFinite(cat.loafBlend), true, `cat ${cat.id} loafBlend became NaN`);
      assert.ok(
        Math.hypot(cat.x, cat.z) <= ARENA_RADIUS,
        `cat ${cat.id} escaped ARENA_RADIUS: r=${Math.hypot(cat.x, cat.z)}`,
      );
    }
  }

  assert.ok(totalStepsEmitted > 20, 'Wandering cats should emit paw-step events over time');
});

test('sweeping mouse cursor near a cat smoothly herds it in guided direction and emits paw steps', () => {
  const sim = new CatSimulation({ seed: 101 });
  const targetCat = sim.cats[0];
  // Place cat cleanly in open clearing so obstacle avoidance doesn't skew direction
  targetCat.x = 0;
  targetCat.z = 0;
  targetCat.vx = 0;
  targetCat.vz = 0;
  targetCat.state = 'loaf';
  targetCat.loafBlend = 1;

  // Sweep pointer from (-1.2, 0) moving smoothly toward +X (+4.5 u/s)
  let pointerX = -1.2;
  const pointerVx = 4.5;
  let enteredHerded = false;
  let emittedTargetSteps = 0;
  let emittedRunningStep = false;

  for (let i = 0; i < 45; i++) {
    const dt = 1 / 60;
    pointerX += pointerVx * dt * 0.45;
    const events = sim.step(dt, {
      active: true,
      x: pointerX,
      z: 0,
      vx: pointerVx,
      vz: 0,
    });

    if (targetCat.state === 'herded') {
      enteredHerded = true;
    }
    for (const ev of events) {
      if (ev.catId === targetCat.id) {
        emittedTargetSteps++;
        if (ev.running) emittedRunningStep = true;
      }
    }
  }

  assert.equal(enteredHerded, true, 'Cat inside herding radius should enter herded state');
  assert.ok(
    targetCat.x > 0.75,
    `Cat should be smoothly herded toward +X guided sweep, got x=${targetCat.x}`,
  );
  assert.ok(
    Math.abs(targetCat.z) < 1.2,
    `Cat should remain generally aligned with +X sweep, got z=${targetCat.z}`,
  );
  assert.ok(emittedTargetSteps >= 2, `Herded cat should emit paw steps, got ${emittedTargetSteps}`);
  assert.equal(emittedRunningStep, true, 'Herded scurry should mark emitted steps as running');
  assert.ok(HERD_RADIUS > 2.0);
});

test('triggerSummon attracts 1-2 nearest cats smoothly toward target without overlapping it', () => {
  const sim = new CatSimulation({ seed: 77 });
  // Place cats at known open positions around clearing
  sim.cats[0].x = -2.8;
  sim.cats[0].z = 1.0;
  sim.cats[1].x = 2.4;
  sim.cats[1].z = 1.2;
  sim.cats[2].x = -5.5;
  sim.cats[2].z = 4.5;
  sim.cats[3].x = 5.2;
  sim.cats[3].z = 4.8;
  sim.cats[4].x = 0.0;
  sim.cats[4].z = -5.5;

  const summonX = 0.0;
  const summonZ = 1.1;
  const summonedIds = sim.triggerSummon(summonX, summonZ, IDLE_POINTER);

  assert.ok(
    summonedIds.length >= 1 && summonedIds.length <= 2,
    `Expected 1-2 summoned cats, got ${summonedIds.length}`,
  );
  assert.equal(summonedIds.includes(0), true);
  assert.equal(summonedIds.includes(1), true);

  const startDists = new Map(
    summonedIds.map((id) => {
      const c = sim.cats[id];
      return [id, Math.hypot(c.x - summonX, c.z - summonZ)];
    }),
  );

  for (let i = 0; i < 240; i++) {
    sim.step(1 / 60, IDLE_POINTER);
  }

  for (const id of summonedIds) {
    const cat = sim.cats[id];
    const endDist = Math.hypot(cat.x - summonX, cat.z - summonZ);
    const initialDist = startDists.get(id) ?? 0;
    assert.ok(
      endDist < initialDist - 0.6,
      `Summoned cat ${id} should move closer: start=${initialDist.toFixed(2)}, end=${endDist.toFixed(2)}`,
    );
    assert.ok(
      endDist >= SUMMON_STOP_DISTANCE * 0.6,
      `Summoned cat ${id} should stop gently outside ripple without overlapping it, got dist=${endDist.toFixed(2)}`,
    );
  }
});

test('obstacle avoidance keeps all cats strictly outside COURTYARD_OBSTACLES radii even under herding pressure', () => {
  const sim = new CatSimulation({ seed: 303 });
  const bench = COURTYARD_OBSTACLES.find((o) => o.kind === 'bench');
  assert.ok(bench, 'Bench obstacle must exist in COURTYARD_OBSTACLES');

  // Place a cat right near the bench and push directly toward the bench center with the cursor
  const cat = sim.cats[0];
  cat.x = bench.x - bench.radius - 0.9;
  cat.z = bench.z;
  cat.vx = 0;
  cat.vz = 0;

  for (let i = 0; i < 180; i++) {
    sim.step(1 / 60, {
      active: true,
      x: cat.x - 0.9,
      z: cat.z,
      vx: 6.0,
      vz: 0,
    });

    for (const c of sim.cats) {
      for (const obs of COURTYARD_OBSTACLES) {
        const dist = Math.hypot(c.x - obs.x, c.z - obs.z);
        assert.ok(
          dist > obs.radius,
          `Cat ${c.id} penetrated ${obs.kind} at step ${i}: dist=${dist.toFixed(3)} <= radius=${obs.radius}`,
        );
      }
    }
  }
});
