import { describe, expect, it } from 'vitest';
import { Camera } from '../../src/render/camera';

/** A phone-sized view of a 24 x 32 tile map, fitted. */
function phoneCam(): Camera {
  const cam = new Camera();
  cam.setWorld(24 * 32, 32 * 32);
  cam.setViewport(390, 500, 0);
  cam.fit();
  return cam;
}

const settle = (cam: Camera) => { for (let k = 0; k < 120 && cam.gliding(); k++) cam.step(1 / 60); };

describe('camera panel cover', () => {
  it('keeps the fitted map in view without a panel', () => {
    const cam = phoneCam(), oy = cam.oy;
    cam.pan(0, -300);
    expect(cam.oy).toBe(oy > 0 ? 0 : oy);
    cam.glideBy(0, -300);
    settle(cam);
    expect(cam.oy).toBeGreaterThanOrEqual(0);
  });

  it('lets the map glide up from under a bottom sheet and back when it closes', () => {
    const cam = phoneCam(), oy = cam.oy, sheet = 290;
    cam.setCover(0, sheet);
    expect(cam.gliding()).toBe(false);
    // bring the bottom row of the map just above the sheet
    const [, y] = cam.toScreen(0, 31 * 32 + 16);
    cam.glideBy(0, cam.H - sheet - 40 - y);
    expect(cam.gliding()).toBe(true);
    cam.step(1 / 60);
    expect(cam.oy).toBeLessThan(oy);
    expect(cam.oy).toBeGreaterThan(oy - 300);
    settle(cam);
    expect(cam.gliding()).toBe(false);
    expect(cam.toScreen(0, 31 * 32 + 16)[1]).toBeCloseTo(cam.H - sheet - 40, 0);
    cam.setCover(0, 0);
    expect(cam.gliding()).toBe(true);
    settle(cam);
    expect(cam.oy).toBeCloseTo(oy, 5);
  });

  it('lets a zoomed map slide left from under a side panel, within limits', () => {
    const cam = new Camera();
    cam.setWorld(24 * 32, 18 * 32);
    cam.setViewport(750, 290, 0);
    cam.zoomAt(375, 145, 3);
    cam.pan(-5000, 0);
    const right = cam.ox;
    cam.setCover(300, 0);
    cam.glideBy(-1000, 0);
    settle(cam);
    expect(cam.ox).toBeCloseTo(right - 300, 5);
  });

  it('stops a glide when the player moves the map', () => {
    const cam = phoneCam();
    cam.setCover(0, 290);
    cam.glideBy(0, -150);
    cam.step(1 / 60);
    cam.pan(0, 10);
    expect(cam.gliding()).toBe(false);
    const oy = cam.oy;
    cam.step(1 / 60);
    expect(cam.oy).toBe(oy);
  });
});
