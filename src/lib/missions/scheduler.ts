export interface SchedulableStep {
  id: string;
  step_order: number;
  status: string;
  input_json: Record<string, unknown> | null;
}

export interface DependencyError {
  stepOrder: number;
  message: string;
}

export interface ExecutionSchedule {
  waves: SchedulableStep[][];
  blocked: DependencyError[];
  errors: DependencyError[];
}

export function readDependsOn(step: { input_json: Record<string, unknown> | null }): number[] {
  const raw = step.input_json?.depends_on;
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw.filter(
        (item): item is number =>
          typeof item === "number" && Number.isInteger(item) && item >= 1
      )
    )
  );
}

export function validateDependencies(
  steps: Array<{ step_order: number; input_json: Record<string, unknown> | null }>
): DependencyError[] {
  const errors: DependencyError[] = [];
  const orders = new Set(steps.map((step) => step.step_order));
  const deps = new Map<number, number[]>();

  for (const step of steps) {
    const dependsOn = readDependsOn(step);
    deps.set(step.step_order, dependsOn);
    for (const dep of dependsOn) {
      if (dep === step.step_order) {
        errors.push({
          stepOrder: step.step_order,
          message: `Schritt ${step.step_order} darf nicht von sich selbst abhängen.`,
        });
      } else if (!orders.has(dep)) {
        errors.push({
          stepOrder: step.step_order,
          message: `Schritt ${step.step_order} hängt von nicht existierendem Schritt ${dep} ab.`,
        });
      }
    }
  }

  // Zyklusprüfung (DFS)
  const state = new Map<number, 0 | 1 | 2>();
  const visit = (order: number, stack: number[]): void => {
    const current = state.get(order) ?? 0;
    if (current === 2) return;
    if (current === 1) {
      errors.push({
        stepOrder: order,
        message: `Zyklische Abhängigkeit erkannt: ${[...stack, order].join(" → ")}.`,
      });
      return;
    }
    state.set(order, 1);
    for (const dep of deps.get(order) ?? []) {
      if (orders.has(dep)) visit(dep, [...stack, order]);
    }
    state.set(order, 2);
  };

  for (const order of orders) visit(order, []);
  return errors;
}

const RUNNABLE_STATUSES = new Set(["pending", "awaiting_approval", "running"]);

/**
 * Berechnet Ausführungswellen anhand der Abhängigkeiten.
 * - Steps in derselben Welle sind unabhängig und dürfen parallel laufen.
 * - Bereits abgeschlossene Schritte gelten als erfüllt.
 * - Fehlgeschlagene, übersprungene oder abgebrochene Abhängigkeiten blockieren
 *   abhängige Schritte.
 */
export function buildExecutionWaves(steps: SchedulableStep[]): ExecutionSchedule {
  const errors = validateDependencies(steps);
  const blocked: DependencyError[] = [];

  if (errors.length > 0) {
    return { waves: [], blocked: [], errors };
  }

  const byOrder = new Map<number, SchedulableStep>();
  for (const step of steps) byOrder.set(step.step_order, step);

  const completed = new Set<number>();
  for (const step of steps) {
    if (step.status === "completed") completed.add(step.step_order);
  }

  const remaining = new Map<number, SchedulableStep>();
  for (const step of steps) {
    if (RUNNABLE_STATUSES.has(step.status)) {
      remaining.set(step.step_order, step);
    }
  }

  const waves: SchedulableStep[][] = [];
  const unsatisfiable = new Set<number>();

  while (remaining.size > 0) {
    const wave: SchedulableStep[] = [];

    for (const [order, step] of remaining) {
      const dependsOn = readDependsOn(step);
      let dependencyBlocked = false;
      let waiting = false;

      for (const dep of dependsOn) {
        if (completed.has(dep)) continue;
        const depStep = byOrder.get(dep);
        if (!depStep) {
          dependencyBlocked = true;
          break;
        }
        if (unsatisfiable.has(dep) || !RUNNABLE_STATUSES.has(depStep.status)) {
          dependencyBlocked = true;
          break;
        }
        waiting = true;
      }

      if (dependencyBlocked) {
        unsatisfiable.add(order);
        blocked.push({
          stepOrder: order,
          message: `Schritt ${order} kann nicht ausgeführt werden, weil eine Abhängigkeit fehlgeschlagen oder übersprungen ist.`,
        });
        remaining.delete(order);
        continue;
      }

      if (!waiting) wave.push(step);
    }

    if (wave.length === 0) {
      // Sollte nach Zyklusprüfung nicht auftreten; defensiv abbrechen.
      for (const order of remaining.keys()) unsatisfiable.add(order);
      break;
    }

    waves.push(wave.sort((a, b) => a.step_order - b.step_order));
    for (const step of wave) {
      remaining.delete(step.step_order);
      completed.add(step.step_order);
    }
  }

  return { waves, blocked, errors: [] };
}
