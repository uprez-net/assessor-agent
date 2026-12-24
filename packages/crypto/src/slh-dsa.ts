import { constantTimeEqual } from "#src/compare.ts";
import { sha256 } from "#src/digest.ts";

/**
 * Verifies SLH-DSA-SHA2-128s signatures (FIPS 205), the post-quantum scheme minisign 2 signs
 * releases with (decision 0014). Neither Web Crypto nor Bun has it. Verification only: it takes
 * public data alone, so there is no secret to leak through its timing. Names follow the standard.
 */

const N = 16;
/** Hypertree: D layers of XMSS trees, each H_PRIME high. */
const D = 7;
const H_PRIME = 9;
/** FORS: K trees, each A high. */
const K = 14;
const A = 12;
/** WOTS+: base-16 digits, 32 of the message and 3 of the checksum. */
const W_MAX = 15;
const WOTS_LEN = 35;

export const SLH_DSA_PUBLIC_KEY_BYTES = 2 * N;
export const SLH_DSA_SIGNATURE_BYTES = N * (1 + K * (1 + A) + D * (WOTS_LEN + H_PRIME));
const MAX_CONTEXT_BYTES = 255;

/** Address types (FIPS 205, section 4.2). */
const WOTS_HASH = 0;
const WOTS_PK = 1;
const TREE = 2;
const FORS_TREE = 3;
const FORS_ROOTS = 4;

const LEAF_MASK = (1 << H_PRIME) - 1;
const TREE_MASK = (1n << BigInt(H_PRIME * (D - 1))) - 1n;

type Bytes = Uint8Array<ArrayBufferLike>;

function hash(...parts: readonly Bytes[]): Uint8Array<ArrayBuffer> {
  const hasher = sha256();
  for (const part of parts) hasher.update(part);
  return hasher.digest();
}

/** Where a hash sits: the layer, tree, type and key pair of a compressed address (section 11.2). */
interface Address {
  readonly layer: number;
  readonly tree: bigint;
  readonly type: number;
  readonly keyPair: number;
}

/** The tweakable hashes F, H and T of section 11.2.1, all SHA-256 cut to N bytes. */
type Tweaked = (address: Address, word1: number, word2: number, ...message: Bytes[]) => Bytes;

function tweakedHash(pkSeed: Bytes): Tweaked {
  const block = new Uint8Array(64);
  block.set(pkSeed);
  return ({ layer, tree, type, keyPair }, word1, word2, ...message) => {
    const address = new Uint8Array(22);
    const view = new DataView(address.buffer);
    view.setUint8(0, layer);
    view.setBigUint64(1, tree);
    view.setUint8(9, type);
    view.setUint32(10, keyPair);
    view.setUint32(14, word1);
    view.setUint32(18, word2);
    return hash(block, address, ...message).subarray(0, N);
  };
}

/** The root above `node` at `index`, from its authentication path (algorithms 11 and 17). */
function rootOf(tweaked: Tweaked, address: Address, node: Bytes, index: number, path: Bytes) {
  let current = node;
  let position = index;
  for (let height = 0; height < path.length / N; height += 1) {
    const sibling = path.subarray(height * N, (height + 1) * N);
    const pair = (position & 1) === 0 ? [current, sibling] : [sibling, current];
    position >>>= 1;
    current = tweaked(address, height + 1, position, ...pair);
  }
  return current;
}

/** The message's base-16 digits, then its checksum's (algorithm 8). */
function wotsDigits(message: Bytes): number[] {
  const digits = [...message].flatMap((byte) => [byte >> 4, byte & 15]);
  const checksum = digits.reduce((sum, digit) => sum + W_MAX - digit, 0);
  return [...digits, (checksum >> 8) & 15, (checksum >> 4) & 15, checksum & 15];
}

/** The WOTS+ public key a signature of `message` leads to (algorithm 8). */
function wotsPublicKey(tweaked: Tweaked, at: Address, message: Bytes, signature: Bytes): Bytes {
  const chains = wotsDigits(message).map((digit, chain) => {
    let node: Bytes = signature.subarray(chain * N, (chain + 1) * N);
    for (let step = digit; step < W_MAX; step += 1) node = tweaked(at, chain, step, node);
    return node;
  });
  return tweaked({ ...at, type: WOTS_PK }, 0, 0, ...chains);
}

/** What the message selects: a leaf in each FORS tree, and the hypertree's tree and leaf. */
function selected(randomiser: Bytes, publicKey: Bytes, message: Bytes, context: Bytes) {
  const pkSeed = publicKey.subarray(0, N);
  const framed = [Uint8Array.of(0, context.length), context, message];
  const inner = hash(randomiser, publicKey, ...framed);
  const digest = hash(randomiser, pkSeed, inner, new Uint8Array(4));
  const view = new DataView(digest.buffer);
  const leaves = Array.from({ length: K }, (_, tree) => {
    const at = Math.floor(tree / 2) * 3;
    const value =
      tree % 2 === 0 ? view.getUint16(at) >> 4 : view.getUint16(at + 1) & ((1 << A) - 1);
    return (tree << A) | value;
  });
  return { leaves, tree: view.getBigUint64(20) & TREE_MASK, leaf: view.getUint16(28) & LEAF_MASK };
}

/** True when `signature` is `publicKey`'s over `message` with `context` (algorithms 20 and 24). */
export function verifySlhDsa(
  publicKey: Bytes,
  message: Bytes,
  signature: Bytes,
  context: Bytes = new Uint8Array(),
): boolean {
  if (publicKey.length !== SLH_DSA_PUBLIC_KEY_BYTES) return false;
  if (signature.length !== SLH_DSA_SIGNATURE_BYTES || context.length > MAX_CONTEXT_BYTES) {
    return false;
  }
  let offset = 0;
  const take = (nodes: number): Bytes => {
    const part = signature.subarray(offset, offset + nodes * N);
    offset += nodes * N;
    return part;
  };
  const tweaked = tweakedHash(publicKey.subarray(0, N));
  const start = selected(take(1), publicKey, message, context);
  let { tree, leaf } = start;

  const fors: Address = { layer: 0, tree, type: FORS_TREE, keyPair: leaf };
  const roots = start.leaves.map((index) => {
    const secret = take(1);
    return rootOf(tweaked, fors, tweaked(fors, 0, index, secret), index, take(A));
  });
  let node = tweaked({ ...fors, type: FORS_ROOTS }, 0, 0, ...roots);

  for (let layer = 0; layer < D; layer += 1) {
    const wots: Address = { layer, tree, type: WOTS_HASH, keyPair: leaf };
    const key = wotsPublicKey(tweaked, wots, node, take(WOTS_LEN));
    node = rootOf(tweaked, { ...wots, type: TREE, keyPair: 0 }, key, leaf, take(H_PRIME));
    leaf = Number(tree & BigInt(LEAF_MASK));
    tree >>= BigInt(H_PRIME);
  }
  return constantTimeEqual(node, publicKey.subarray(N));
}
