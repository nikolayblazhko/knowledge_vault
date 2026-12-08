import { HttpError } from './http.js';

type MaintenanceState = {
  active: boolean;
  reason: string;
  fatal: boolean;
};

const state: MaintenanceState = {
  active: false,
  reason: '',
  fatal: false,
};

export function maintenanceSnapshot(): { active: boolean; reason: string } {
  return { active: state.active, reason: state.reason };
}

export function isMaintenanceActive(): boolean {
  return state.active;
}

export function isMaintenanceFatal(): boolean {
  return state.fatal;
}

/** Blocks every mutating HTTP request until endMaintenance() is called. */
export function beginMaintenance(reason: string): void {
  if (state.active) {
    throw new HttpError(
      409,
      'Уже выполняется резервное копирование или восстановление',
      'maintenance_active',
    );
  }
  state.active = true;
  state.reason = reason;
}

export function endMaintenance(): void {
  if (state.fatal) return;
  state.active = false;
  state.reason = '';
}

/**
 * Marks the process as unfit for further requests. Used after the database
 * pool was closed during a restore: the container is restarted right away.
 */
export function markMaintenanceFatal(): void {
  state.active = true;
  state.fatal = true;
  state.reason = 'restore';
}
