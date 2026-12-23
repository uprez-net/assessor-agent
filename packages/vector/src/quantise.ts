import { EMBEDDING_DIMENSIONS, MAX_STORED_DIMENSIONS } from "@aa/core";

/** The int8 scale: a unit vector's components times this, rounded, fit in -127 to 127. */
export const INT8_SCALE = 127;

/**
 * The dimensions an embedding of `length` is stored at (BUILD-SPEC Vector store, decision 0011).
 * A Matryoshka-trained model's first `EMBEDDING_DIMENSIONS`, or all of a shorter one, rounded down
 * to a whole byte of sign codes (zero for one too short to store). Any other model's whole vector,
 * padded with zeros to a whole byte (which changes no similarity), never cut; null when that is
 * wider than the index stores.
 */
export function storedDimensions(length: number, matryoshka: boolean): number | null {
  if (matryoshka) return Math.floor(Math.min(length, EMBEDDING_DIMENSIONS) / 8) * 8;
  const whole = Math.ceil(length / 8) * 8;
  return whole <= MAX_STORED_DIMENSIONS ? whole : null;
}

/**
 * The first `dimensions` components of `embedding`, zeros past its end, L2-normalised (all zero
 * stays all zero).
 */
export function unitVector(embedding: Float32Array, dimensions: number): Float32Array {
  const unit = new Float32Array(dimensions);
  unit.set(embedding.subarray(0, dimensions));
  let squares = 0;
  for (const value of unit) squares += value * value;
  const norm = Math.sqrt(squares);
  if (norm > 0) for (let i = 0; i < unit.length; i += 1) unit[i] = (unit[i] ?? 0) / norm;
  return unit;
}

/** `embedding` shortened or padded, L2-normalised and quantised to int8 (BUILD-SPEC Vector store). */
export function quantise(embedding: Float32Array, dimensions: number): Int8Array<ArrayBuffer> {
  const unit = unitVector(embedding, dimensions);
  const out = new Int8Array(dimensions);
  for (let i = 0; i < dimensions; i += 1) {
    out[i] = Math.max(-INT8_SCALE, Math.min(INT8_SCALE, Math.round((unit[i] ?? 0) * INT8_SCALE)));
  }
  return out;
}
