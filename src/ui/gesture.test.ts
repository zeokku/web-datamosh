import { describe, expect, test } from "bun:test";
import { applyGesture, type GestureStart, type Point, wrapDegrees } from "./gesture.ts";

const start = (rotation = 0, pointer: Point = { x: 0, y: 0 }): GestureStart => ({
  placement: { x: 100, y: 50, scaleX: 1, scaleY: 1, rotation },
  unit: { width: 80, height: 40 },
  pointer,
});

/** A corner of the placed picture in project pixels; `hx`/`hy` are -1 or 1. */
function corner(p: GestureStart["placement"], unit: GestureStart["unit"], hx: number, hy: number): Point {
  const [lx, ly] = [(hx * unit.width * p.scaleX) / 2, (hy * unit.height * p.scaleY) / 2];
  const r = (p.rotation * Math.PI) / 180;
  return { x: p.x + lx * Math.cos(r) - ly * Math.sin(r), y: p.y + lx * Math.sin(r) + ly * Math.cos(r) };
}

const close = (a: Point, b: Point) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

describe("applyGesture", () => {
  test("move offsets the center by the pointer travel", () => {
    const p = applyGesture({ kind: "move" }, start(30, { x: 5, y: 5 }), { x: 15, y: -5 }, false);
    expect(p).toMatchObject({ x: 110, y: 40, scaleX: 1, scaleY: 1, rotation: 30 });
  });

  test("an edge stretches one axis and keeps the opposite edge in place", () => {
    const s = start();
    const p = applyGesture({ kind: "resize", hx: 1, hy: 0 }, s, { x: 20, y: 7 }, false);
    expect(p.scaleX).toBeCloseTo(100 / 80);
    expect(p.scaleY).toBe(1);
    close(corner(p, s.unit, -1, -1), corner(s.placement, s.unit, -1, -1));
  });

  test("a rotated edge stretches along the picture's own axis", () => {
    const s = start(90);
    // Rotated 90° clockwise, the picture's right edge faces down, so dragging down by 20 widens it.
    const p = applyGesture({ kind: "resize", hx: 1, hy: 0 }, s, { x: 0, y: 20 }, false);
    expect(p.scaleX).toBeCloseTo(100 / 80);
    expect(p.scaleY).toBeCloseTo(1);
    close(corner(p, s.unit, -1, 1), corner(s.placement, s.unit, -1, 1));
  });

  test("a corner keeps the X/Y ratio and the opposite corner in place", () => {
    const s = { ...start(25), placement: { ...start(25).placement, scaleX: 2, scaleY: 0.5 } };
    const p = applyGesture({ kind: "resize", hx: 1, hy: 1 }, s, { x: 30, y: 10 }, false);
    expect(p.scaleX / p.scaleY).toBeCloseTo(4);
    close(corner(p, s.unit, -1, -1), corner(s.placement, s.unit, -1, -1));
  });

  test("resizing past the opposite edge stops at a minimum size", () => {
    const p = applyGesture({ kind: "resize", hx: 0, hy: -1 }, start(), { x: 0, y: 500 }, false);
    expect(p.scaleY * 40).toBeCloseTo(2);
  });

  test("rotate follows the pointer's angle around the center and snaps with Shift", () => {
    const s = start(0, { x: 150, y: 50 });
    expect(applyGesture({ kind: "rotate" }, s, { x: 100, y: 100 }, false).rotation).toBeCloseTo(90);
    expect(applyGesture({ kind: "rotate" }, s, { x: 150, y: 60 }, true).rotation).toBe(15);
  });
});

test("wrapDegrees keeps angles in [-180, 180)", () => {
  expect(wrapDegrees(190)).toBe(-170);
  expect(wrapDegrees(-190)).toBe(170);
  expect(wrapDegrees(180)).toBe(-180);
  expect(wrapDegrees(45)).toBe(45);
});
