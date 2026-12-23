import { describe, expect, it } from 'vitest';
import { CarPhysics, type CarInput, type SurfaceSample } from '../src/game/car/CarPhysics';

const tarmac: SurfaceSample = { grip: 1, drag: 0, onRoad: true };
const snow: SurfaceSample = { grip: 0.55, drag: 0, onRoad: true };
const idle: CarInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
const full: CarInput = { throttle: 1, brake: 0, steer: 0, handbrake: false };

function run(car: CarPhysics, input: CarInput, surface: SurfaceSample, seconds: number) {
  const dt = 1 / 120;
  for (let t = 0; t < seconds; t += dt) car.step(dt, input, surface);
}

describe('CarPhysics', () => {
  it('accelerates forward along its heading', () => {
    const car = new CarPhysics();
    car.reset(0, 0, 0);
    run(car, full, tarmac, 3);
    expect(car.forwardSpeed).toBeGreaterThan(20);
    expect(car.z).toBeGreaterThan(20);
    expect(Math.abs(car.x)).toBeLessThan(0.01);
  });

  it('is speed limited', () => {
    const car = new CarPhysics();
    run(car, full, tarmac, 40);
    expect(car.speed).toBeLessThan(car.spec.maxSpeed + 1);
    expect(car.gear).toBeGreaterThanOrEqual(5);
  });

  it('turns right when steering right', () => {
    const car = new CarPhysics();
    run(car, full, tarmac, 2);
    run(car, { ...full, steer: 1 }, tarmac, 1);
    // facing +z, right is -x
    expect(car.x).toBeLessThan(-1);
  });

  it('slides more on snow than on tarmac', () => {
    const a = new CarPhysics();
    const b = new CarPhysics();
    for (const [car, s] of [[a, tarmac], [b, snow]] as const) {
      run(car, full, s, 3);
      run(car, { ...full, steer: 1 }, s, 0.6);
    }
    expect(Math.abs(b.slip)).toBeGreaterThan(Math.abs(a.slip));
  });

  it('brakes to a stop and then reverses', () => {
    const car = new CarPhysics();
    run(car, full, tarmac, 2);
    run(car, { ...idle, brake: 1 }, tarmac, 4);
    expect(car.forwardSpeed).toBeLessThan(0);
    expect(car.gear).toBe(-1);
  });

  it('resolves circle collisions', () => {
    const car = new CarPhysics();
    car.reset(0, 0, 0);
    car.vz = 20;
    car.z = 2;
    const impact = car.collideCircle(0, 3, 1);
    expect(impact).toBeGreaterThan(0);
    expect(car.vz).toBeLessThan(0);
    expect(Math.hypot(car.x, car.z - 3)).toBeGreaterThanOrEqual(2.59);
  });
});

describe('keyboard steering sensitivity', async () => {
  const { Input } = await import('../src/input/Input');
  const fakeWindow = () => {
    const handlers: Record<string, (e: unknown) => void> = {};
    return {
      addEventListener: (t: string, h: (e: unknown) => void) => (handlers[t] = h),
      press: (code: string) => handlers.keydown({ code, repeat: false, preventDefault() {} }),
    };
  };

  const steerAfter = (sensitivity: number, seconds: number) => {
    const w = fakeWindow();
    const input = new Input(w as unknown as Window);
    input.keyboardSensitivity = sensitivity;
    w.press('ArrowRight');
    let s = 0;
    for (let t = 0; t < seconds; t += 1 / 60) s = input.update(1 / 60).steer;
    return s;
  };

  it('lower sensitivity gives less lock and a slower ramp', () => {
    expect(steerAfter(0.2, 3)).toBeCloseTo(0.44, 2);
    expect(steerAfter(1, 3)).toBeCloseTo(1, 2);
    expect(steerAfter(0.2, 0.1)).toBeLessThan(steerAfter(1, 0.1));
  });
});
