const TRANSFORMERS_URL =
  "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1";

export class VisionRuntime {
  #library;
  #pipelines = new Map();
  #device = "wasm";
  #configured = false;

  async setup() {
    this.#library ??= await import(TRANSFORMERS_URL);
    const { env } = this.#library;
    env.allowLocalModels = false;
    env.useBrowserCache = true;
    env.backends.onnx.wasm.numThreads = 1;
    if (!this.#configured) {
      this.#device = globalThis.navigator?.gpu ? "webgpu" : "wasm";
      this.#configured = true;
    }
    return { library: this.#library, device: this.#device };
  }

  async pipeline(task, model, options = {}) {
    const { library, device } = await this.setup();
    const key = JSON.stringify([task, model, options.dtype ?? "q8", device]);
    let pending = this.#pipelines.get(key);
    if (!pending) {
      pending = library
        .pipeline(task, model, {
          dtype: options.dtype ?? "q8",
          device,
          progress_callback: options.progressCallback,
        })
        .catch(async (error) => {
          if (device !== "webgpu") throw error;
          this.#device = "wasm";
          const fallbackKey = JSON.stringify([
            task,
            model,
            options.dtype ?? "q8",
            "wasm",
          ]);
          const fallback = library.pipeline(task, model, {
            dtype: options.dtype ?? "q8",
            device: "wasm",
            progress_callback: options.progressCallback,
          });
          this.#pipelines.set(fallbackKey, fallback);
          return fallback;
        });
      this.#pipelines.set(key, pending);
    }
    return pending;
  }

  async dispose() {
    const settled = await Promise.allSettled(this.#pipelines.values());
    await Promise.all(
      settled.map(({ value }) => value?.dispose?.()).filter(Boolean),
    );
    this.#pipelines.clear();
  }
}
