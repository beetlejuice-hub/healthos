/// <reference lib="webworker" />
/**
 * Notes by meaning (PLAN 230; owner, 1 Dec: "transformers.js with all-MiniLM-L6-v2 — yes"). A small sentence model
 * (all-MiniLM-L6-v2, 8-bit, ~23 MB, fetched once and kept by the browser) runs here, off the page's thread: texts in,
 * one 384-number vector each out (mean-pooled, normalised, so a dot product is the cosine). Nothing leaves the phone.
 */
import type { FeatureExtractionPipeline } from "@huggingface/transformers";

/** The library comes from the CDN, not the app's bundle: its runtime (27 MB of wasm) is over Cloudflare's 25 MB a file,
 *  and it's only fetched by a phone that searches its notes. Pinned to the version the types are from. */
const LIB = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2";

let extractor: Promise<FeatureExtractionPipeline> | null = null;
const load = () => (extractor ??= (async () => {
  const t = (await import(/* @vite-ignore */ LIB)) as typeof import("@huggingface/transformers");
  // the model comes from Hugging Face; the app's own origin would answer /models/… with the app page
  t.env.allowLocalModels = false;
  return (await t.pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", { dtype: "q8" })) as FeatureExtractionPipeline;
})());

self.onmessage = async (e: MessageEvent<{ id: number; texts: string[] }>) => {
  const { id, texts } = e.data;
  try {
    const ex = await load();
    const out = await ex(texts, { pooling: "mean", normalize: true });
    const dim = out.dims[out.dims.length - 1], data = out.data as Float32Array;
    const vecs = texts.map((_, i) => Array.from(data.subarray(i * dim, (i + 1) * dim), (v) => Math.round(v * 1000) / 1000));
    (self as unknown as Worker).postMessage({ id, vecs });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
};
