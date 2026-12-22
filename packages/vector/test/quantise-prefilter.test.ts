import { describe, expect, test } from "bun:test";
import { signCodesOf } from "@aa/crypto";
import fc from "fast-check";
import { nearestBySignCodes } from "#src/prefilter.ts";
import { INT8_SCALE, quantise, storedDimensions, unitVector } from "#src/quantise.ts";

const floats = (length: number) =>
  fc.array(fc.float({ min: -100, max: 100, noNaN: true }), {
    minLength: length,
    maxLength: length,
  });

describe("quantise", () => {
  test("a Matryoshka model keeps its first 512 dimensions, or all of a shorter one, in whole bytes", () => {
    expect(storedDimensions(1024, true)).toBe(512);
    expect(storedDimensions(896, true)).toBe(512);
    expect(storedDimensions(384, true)).toBe(384);
    expect(storedDimensions(390, true)).toBe(384);
    expect(storedDimensions(7, true)).toBe(0);
  });

  test("any other model is stored whole, padded to a whole byte, never cut (decision 0011)", () => {
    expect(storedDimensions(1024, false)).toBe(1024);
    expect(storedDimensions(768, false)).toBe(768);
    expect(storedDimensions(390, false)).toBe(392);
    expect(storedDimensions(4096, false)).toBe(4096);
    expect(storedDimensions(4097, false)).toBeNull();
  });

  test("padding with zeros changes no similarity", () => {
    fc.assert(
      fc.property(floats(13), (values) => {
        const embedding = Float32Array.from(values);
        const padded = unitVector(embedding, 16);
        const exact = unitVector(embedding, 13);
        expect([...padded.subarray(13)]).toEqual([0, 0, 0]);
        exact.forEach((value, d) => {
          expect(Math.abs(value - (padded[d] ?? 0))).toBeLessThan(1e-6);
        });
      }),
    );
  });

  test("truncates, L2-normalises and rounds each component to the nearest int8 step", () => {
    fc.assert(
      fc.property(floats(24), (values) => {
        const embedding = Float32Array.from(values);
        const unit = unitVector(embedding, 16);
        const quantised = quantise(embedding, 16);
        expect(quantised).toHaveLength(16);
        const norm = Math.hypot(...unit);
        expect(norm === 0 || Math.abs(norm - 1) < 1e-5).toBe(true);
        quantised.forEach((value, d) => {
          expect(Math.abs(value - (unit[d] ?? 0) * INT8_SCALE)).toBeLessThanOrEqual(0.5 + 1e-4);
        });
      }),
    );
  });

  test("an all-zero embedding stays all zero", () => {
    expect([...quantise(new Float32Array(8), 8)]).toEqual(Array(8).fill(0));
  });
});

describe("the sign-code prefilter", () => {
  /** The `keep` nearest positions by brute force: distance, then position. */
  function bruteForce(codes: Uint8Array, count: number, query: Uint8Array, keep: number) {
    const width = query.length;
    const distance = (vector: number) => {
      let bits = 0;
      for (let b = 0; b < width; b += 1) {
        let x = (codes[vector * width + b] ?? 0) ^ (query[b] ?? 0);
        for (; x > 0; x >>= 1) bits += x & 1;
      }
      return bits;
    };
    return Array.from({ length: count }, (_, v) => v)
      .sort((a, b) => distance(a) - distance(b) || a - b)
      .slice(0, keep)
      .sort((a, b) => a - b);
  }

  test("keeps exactly the nearest vectors by Hamming distance, ties in position order", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 1, max: 60 }),
        fc.integer({ min: 1, max: 70 }),
        fc.infiniteStream(fc.integer({ min: 0, max: 255 })),
        (width, count, keep, bytes) => {
          const iterator = bytes[Symbol.iterator]();
          const next = () => iterator.next().value as number;
          const codes = Uint8Array.from({ length: count * width }, next);
          const query = Uint8Array.from({ length: width }, next);
          const kept = [...nearestBySignCodes(codes, count, query, keep)];
          expect(kept).toEqual(bruteForce(codes, count, query, keep));
        },
      ),
    );
  });

  test("a vector's own sign codes are nearest to it", () => {
    const vectors = Int8Array.from([5, -3, 0, 7, -1, -2, 9, 4, -8, 6, 1, -5, 3, 2, -7, 0]);
    const { codes } = signCodesOf({ dimensions: 8, count: 2, vectors });
    const second = codes.subarray(1, 2);
    expect([...nearestBySignCodes(codes, 2, second, 1)]).toEqual([1]);
  });
});
