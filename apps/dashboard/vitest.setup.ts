import { Buffer } from 'node:buffer';
import { webcrypto } from 'node:crypto';
import '@testing-library/jest-dom/vitest';

// jsdom's selector engine re-enters Element.matches(':fullscreen') when Radix
// looks for a portal container. jsdom has no native fullscreen implementation.
const matches = Element.prototype.matches;
Element.prototype.matches = function (selector: string) {
  if (selector === ':fullscreen') return this.ownerDocument.fullscreenElement === this;
  return matches.call(this, selector);
};

Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
  configurable: true,
  value: () => {},
});

// jsdom has no viewport media queries. Component tests use the desktop sidebar.
Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  value: (media: string) => ({
    media,
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }),
});

// cmdk uses ResizeObserver to size its list. jsdom does not perform layout.
if (typeof ResizeObserver === 'undefined') {
  Object.defineProperty(globalThis, 'ResizeObserver', {
    configurable: true,
    value: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  });
}
Object.defineProperties(HTMLElement.prototype, {
  hasPointerCapture: { configurable: true, value: () => false },
  setPointerCapture: { configurable: true, value: () => {} },
  releasePointerCapture: { configurable: true, value: () => {} },
});

function toNodeBuffer(source: BufferSource): Buffer<ArrayBuffer> {
  const values =
    'buffer' in source
      ? Array.from(new Uint8Array(source.buffer, source.byteOffset, source.byteLength))
      : Array.from(new Uint8Array(source));
  return Buffer.from(values);
}

// Node's Web Crypto rejects BufferSource values created in the jsdom realm.
// Normalize inputs before the two methods used by the browser TOTP code.
const nodeSubtle = webcrypto.subtle;
const testSubtle = new Proxy(nodeSubtle, {
  get(target, property) {
    if (property === 'importKey') {
      return (
        _format: 'raw',
        keyData: BufferSource,
        algorithm: HmacImportParams,
        extractable: boolean,
        keyUsages: KeyUsage[],
      ) => target.importKey('raw', toNodeBuffer(keyData), algorithm, extractable, keyUsages);
    }
    if (property === 'sign') {
      return (algorithm: AlgorithmIdentifier, key: CryptoKey, data: BufferSource) =>
        target.sign(algorithm, key, toNodeBuffer(data));
    }
    const value = Reflect.get(target, property, target);
    return typeof value === 'function' ? value.bind(target) : value;
  },
}) as SubtleCrypto;

const testCrypto = Object.create(webcrypto) as Crypto;
Object.defineProperty(testCrypto, 'subtle', { value: testSubtle });
Object.defineProperty(globalThis, 'crypto', { value: testCrypto, configurable: true });
