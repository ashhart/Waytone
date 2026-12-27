import type { InstallManifest, ModelFile } from './types'

export const defaultModelId = 'qwen3.5-2b'
export const defaultRepository = 'mlx-community/Qwen3.5-2B-MLX-4bit'
export const pinnedRevision = '93760be4f1f69842a46bc13dbdc0f19e291392a3'

// The native installer streams each file once and checks these pinned sizes and digests.
const checkpoint: readonly Omit<ModelFile, 'url'>[] = [
  { path: 'chat_template.jinja', size: 7_755, sha256: '273d8e0e683b885071fb17e08d71e5f2a5ddfb5309756181681de4f5a1822d80' },
  { path: 'config.json', size: 3_113, sha256: 'beb7fc5a6e0405fe332821cf1a8ef7b69bb390a8c8933171647de5579debf949' },
  { path: 'model.safetensors', size: 1_722_271_785, sha256: '713fe7e5d3c3965f7106b0d0ee17615f7869c23c8d327996df8c1196fbcf07d5' },
  { path: 'model.safetensors.index.json', size: 81_722, sha256: '8294c05cca7d53a6c33e3db2b379539bd296d054e0b689711b16b6ac93c7e49d' },
  { path: 'tokenizer.json', size: 19_989_343, sha256: '87a7830d63fcf43bf241c3c5242e96e62dd3fdc29224ca26fed8ea333db72de4' },
  { path: 'tokenizer_config.json', size: 1_139, sha256: 'e98f1901ac6f0adff67b1d540bfa0c36ac1a0cf59eb72ed78146ef89aafa1182' },
  { path: 'vocab.json', size: 6_722_759, sha256: 'ce99b4cb2983d118806ce0a8b777a35b093e2000a503ebde25853284c9dfa003' },
]

export function checkCancellation(signal?: AbortSignal) {
  if (signal?.aborted) {
    const error = new Error('Model installation cancelled.')
    error.name = 'AbortError'
    throw error
  }
}

export async function createDefaultManifest(signal?: AbortSignal): Promise<InstallManifest> {
  checkCancellation(signal)
  const base = `https://huggingface.co/${defaultRepository}/resolve/${pinnedRevision}`
  const files = checkpoint.map((file) => ({ ...file, url: `${base}/${file.path}` }))
  return { modelId: defaultModelId, revision: pinnedRevision, files, maxTotalBytes: 8 * 1024 * 1024 * 1024 }
}
