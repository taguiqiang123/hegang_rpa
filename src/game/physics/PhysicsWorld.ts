import RAPIER from '@dimforge/rapier3d-compat';

let rapierInitialized = false;

export class PhysicsWorld {
  public readonly rapier = RAPIER;
  public readonly world: RAPIER.World;

  private constructor() {
    this.world = new RAPIER.World({ x: 0.0, y: -9.81, z: 0.0 });
    this.world.timestep = 1 / 60;
    this.world.numSolverIterations = 6;
  }

  static async create(): Promise<PhysicsWorld> {
    if (!rapierInitialized) {
      await RAPIER.init();
      rapierInitialized = true;
    }
    return new PhysicsWorld();
  }

  step(): void {
    this.world.step();
  }

  dispose(): void {
    this.world.free();
  }
}
