// Bound both entry count and compressed bytes, including when a file is replaced.
export class AssetCache {
  #items = new Map();
  #bytes = 0;
  constructor(maxBytes=4*1024*1024, maxEntries=64) {
    this.maxBytes=maxBytes;
    this.maxEntries=maxEntries;
  }
  get bytes() { return this.#bytes; }
  get size() { return this.#items.size; }

  #remove(key) {
    const old=this.#items.get(key);
    if (!old) return;
    this.#bytes-=old.gzBuf.length;
    this.#items.delete(key);
  }

  resolve(key,etag,encode) {
    const old=this.#items.get(key);
    if (old?.etag===etag) {
      this.#items.delete(key);
      this.#items.set(key,old);
      return old.gzBuf;
    }
    this.#remove(key);
    const gzBuf=encode();
    if (gzBuf.length>this.maxBytes || this.maxEntries<1) return gzBuf;
    while (this.#items.size>=this.maxEntries || this.#bytes+gzBuf.length>this.maxBytes)
      this.#remove(this.#items.keys().next().value);
    this.#items.set(key,{etag,gzBuf});
    this.#bytes+=gzBuf.length;
    return gzBuf;
  }
}
