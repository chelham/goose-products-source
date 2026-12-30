// One queue per client. Only identical, still pending reads share a response.
export class ReadQueue {
  #active = 0;
  #waiting = [];
  #pending = new Map();

  constructor(limit = 4, maxWaiting = 64) {
    this.limit = limit;
    this.maxWaiting = maxWaiting;
  }

  async run(key, execute) {
    const shared = this.#pending.get(key);
    if (shared) return structuredClone(await shared);
    if (this.#active >= this.limit && this.#waiting.length >= this.maxWaiting)
      throw Error('领星读取队列已满，请稍后重试');
    const task = this.#schedule(execute);
    this.#pending.set(key, task);
    try { return await task; }
    finally { this.#pending.delete(key); }
  }

  async #schedule(execute) {
    if (this.#active >= this.limit)
      await new Promise(resolve => this.#waiting.push(resolve));
    else this.#active++;
    try { return await execute(); }
    finally {
      const next = this.#waiting.shift();
      if (next) next();
      else this.#active--;
    }
  }
}
