import type { EnvironmentMaintenanceStatus } from "@kiss-worker/protocol";

type DatabaseHealth = {
  schemaVersion: number;
  expectedSchemaVersion: number;
  integrity: "ok" | "error";
};

export interface EnvironmentMaintenanceDatabase {
  getDatabaseHealth(): DatabaseHealth;
  repairDatabase(): DatabaseHealth;
}

export class EnvironmentMaintenanceService {
  readonly #database: EnvironmentMaintenanceDatabase;
  readonly #now: () => Date;

  constructor(
    database: EnvironmentMaintenanceDatabase,
    now: () => Date = () => new Date(),
  ) {
    this.#database = database;
    this.#now = now;
  }

  check(): EnvironmentMaintenanceStatus {
    return this.#response(this.#database.getDatabaseHealth());
  }

  repair(): EnvironmentMaintenanceStatus {
    return this.#response(this.#database.repairDatabase());
  }

  #response(health: DatabaseHealth): EnvironmentMaintenanceStatus {
    const ready =
      health.integrity === "ok" &&
      health.schemaVersion === health.expectedSchemaVersion;
    return {
      checkedAt: this.#now().toISOString(),
      status: ready ? "ready" : "error",
      schemaVersion: health.schemaVersion,
      expectedSchemaVersion: health.expectedSchemaVersion,
      integrity: health.integrity,
      ...(ready ? {} : { message: "Application data needs attention" }),
    };
  }
}
