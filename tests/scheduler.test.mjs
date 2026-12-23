import test from "node:test";
import assert from "node:assert/strict";

import {
  buildExecutionWaves,
  readDependsOn,
  validateDependencies,
} from "../src/lib/missions/scheduler.ts";

function step(step_order, status = "pending", dependsOn = []) {
  return {
    id: `step-${step_order}`,
    step_order,
    status,
    input_json: dependsOn.length > 0 ? { depends_on: dependsOn } : {},
  };
}

test("scheduler: readDependsOn filtert ungültige Werte", () => {
  assert.deepEqual(readDependsOn({ input_json: { depends_on: [1, 2, 2, "x", 0, 1.5] } }), [1, 2]);
  assert.deepEqual(readDependsOn({ input_json: {} }), []);
  assert.deepEqual(readDependsOn({ input_json: null }), []);
});

test("scheduler: validateDependencies erkennt Selbst-, fehlende und zyklische Abhängigkeiten", () => {
  const self = validateDependencies([step(1, "pending", [1])]);
  assert.ok(self.length >= 1);
  assert.match(self[0].message, /nicht von sich selbst/);
  assert.equal(validateDependencies([step(1, "pending", [9])]).length, 1);
  const cycle = validateDependencies([
    step(1, "pending", [2]),
    step(2, "pending", [1]),
  ]);
  assert.ok(cycle.length > 0);
  assert.match(cycle[0].message, /Zyklische Abhängigkeit/);
  assert.deepEqual(
    validateDependencies([step(1), step(2, "pending", [1])]),
    []
  );
});

test("scheduler: Wellen respektieren Abhängigkeiten und Parallelität", () => {
  const schedule = buildExecutionWaves([
    step(1),
    step(2, "pending", [1]),
    step(3, "pending", [1]),
    step(4, "pending", [2, 3]),
  ]);
  assert.equal(schedule.errors.length, 0);
  assert.equal(schedule.blocked.length, 0);
  assert.deepEqual(
    schedule.waves.map((wave) => wave.map((item) => item.step_order)),
    [[1], [2, 3], [4]]
  );
});

test("scheduler: abgeschlossene Schritte gelten als erfüllt und werden nicht erneut geplant", () => {
  const schedule = buildExecutionWaves([
    step(1, "completed"),
    step(2, "pending", [1]),
    step(3, "awaiting_approval", [1]),
  ]);
  assert.deepEqual(
    schedule.waves.map((wave) => wave.map((item) => item.step_order)),
    [[2, 3]]
  );
});

test("scheduler: fehlgeschlagene Abhängigkeit blockiert Folgeschritte", () => {
  const schedule = buildExecutionWaves([
    step(1, "failed"),
    step(2, "pending", [1]),
    step(3, "pending", [2]),
    step(4, "pending"),
  ]);
  assert.deepEqual(
    schedule.waves.map((wave) => wave.map((item) => item.step_order)),
    [[4]]
  );
  assert.deepEqual(
    schedule.blocked.map((item) => item.stepOrder).sort(),
    [2, 3]
  );
  assert.match(schedule.blocked[0].message, /Abhängigkeit/);
});

test("scheduler: ungültige Pläne liefern Fehler und keine Wellen", () => {
  const schedule = buildExecutionWaves([
    step(1, "pending", [2]),
    step(2, "pending", [1]),
  ]);
  assert.equal(schedule.waves.length, 0);
  assert.ok(schedule.errors.length > 0);
});
