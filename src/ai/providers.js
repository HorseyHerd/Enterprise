// AI providers Enterprise can use. Local ones run on this computer; cloud ones use your own key.
// "openai" style means an OpenAI-compatible /chat/completions API.

export const PROVIDERS = {
  local: {
    name: 'Enterprise Local AI', short: 'Local', style: 'openai', local: true, needsKey: false, builtin: true,
    desc: 'Runs open AI models directly on this computer (llama.cpp). Private, free and unlimited. Works offline after a one-time model download.',
    caps: ['chat', 'code'],
  },
  localimage: {
    name: 'Enterprise Image AI', short: 'Local', style: 'localimage', local: true, needsKey: false, builtin: true,
    desc: 'Makes and edits pictures directly on this computer (stable-diffusion.cpp). Comes with the Enterprise desktop app: private, free, unlimited and offline.',
    caps: ['image'],
  },
  ollama: {
    name: 'Ollama', style: 'openai', local: true, needsKey: false, baseUrl: 'http://127.0.0.1:11434/v1',
    desc: 'Use models you have installed with Ollama (ollama.com).', caps: ['chat', 'code', 'vision'], site: 'https://ollama.com',
  },
  lmstudio: {
    name: 'LM Studio', style: 'openai', local: true, needsKey: false, baseUrl: 'http://127.0.0.1:1234/v1',
    desc: 'Use the model loaded in LM Studio’s local server.', caps: ['chat', 'code'], site: 'https://lmstudio.ai',
  },
  anthropic: {
    name: 'Anthropic Claude', style: 'anthropic', needsKey: true, keyUrl: 'https://console.anthropic.com/settings/keys',
    desc: 'Claude models. Excellent for coding, writing and analysis.',
    models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'], defaultModel: 'claude-opus-5-5', caps: ['chat', 'code', 'vision'],
  },
  openai: {
    name: 'OpenAI', style: 'openai', needsKey: true, baseUrl: 'https://api.openai.com/v1', keyUrl: 'https://platform.openai.com/api-keys',
    desc: 'GPT models, image generation (gpt-image-1), Whisper transcription and voices.',
    models: ['gpt-5', 'gpt-5-mini', 'gpt-4.1', 'gpt-4.1-mini'], defaultModel: 'gpt-5-mini', caps: ['chat', 'code', 'vision', 'image', 'stt', 'tts'],
  },
  gemini: {
    name: 'Google Gemini', style: 'gemini', needsKey: true, keyUrl: 'https://aistudio.google.com/apikey',
    desc: 'Gemini models with strong vision, plus image generation.',
    models: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'], defaultModel: 'gemini-2.5-flash', caps: ['chat', 'code', 'vision', 'image'],
  },
  mistral: { name: 'Mistral', style: 'openai', needsKey: true, baseUrl: 'https://api.mistral.ai/v1', keyUrl: 'https://console.mistral.ai/api-keys', models: ['mistral-large-latest', 'codestral-latest', 'mistral-small-latest'], defaultModel: 'mistral-large-latest', caps: ['chat', 'code'] },
  groq: { name: 'Groq', style: 'openai', needsKey: true, baseUrl: 'https://api.groq.com/openai/v1', keyUrl: 'https://console.groq.com/keys', models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'], defaultModel: 'llama-3.3-70b-versatile', caps: ['chat', 'code', 'stt'] },
  openrouter: { name: 'OpenRouter', style: 'openai', needsKey: true, baseUrl: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/keys', models: ['openrouter/auto'], defaultModel: 'openrouter/auto', caps: ['chat', 'code', 'vision'] },
  deepseek: { name: 'DeepSeek', style: 'openai', needsKey: true, baseUrl: 'https://api.deepseek.com/v1', keyUrl: 'https://platform.deepseek.com/api_keys', models: ['deepseek-chat', 'deepseek-reasoner'], defaultModel: 'deepseek-chat', caps: ['chat', 'code'] },
  xai: { name: 'xAI Grok', style: 'openai', needsKey: true, baseUrl: 'https://api.x.ai/v1', keyUrl: 'https://console.x.ai', models: [], defaultModel: '', caps: ['chat', 'code', 'vision'] },
  together: { name: 'Together AI', style: 'openai', needsKey: true, baseUrl: 'https://api.together.xyz/v1', keyUrl: 'https://api.together.ai/settings/api-keys', models: [], defaultModel: '', caps: ['chat', 'code'] },
  custom: { name: 'Custom (OpenAI-compatible)', style: 'openai', needsKey: false, baseUrl: '', desc: 'Any server that speaks the OpenAI chat API (vLLM, llama.cpp server, Jan, LocalAI…).', models: [], defaultModel: '', caps: ['chat', 'code'], editableUrl: true },
  stability: { name: 'Stability AI', style: 'stability', needsKey: true, keyUrl: 'https://platform.stability.ai/account/keys', desc: 'Stable Image generation and inpainting.', caps: ['image'] },
  a1111: { name: 'Stable Diffusion WebUI', style: 'a1111', local: true, needsKey: false, baseUrl: 'http://127.0.0.1:7860', desc: 'Your local AUTOMATIC1111 / Forge server (start it with --api).', caps: ['image'], editableUrl: true },
};

/** Recommended local models (downloaded once, run on this computer). Sizes are approximate. */
export const LOCAL_CATALOG = [
  { id: 'qwen2.5-1.5b', name: 'Qwen2.5 1.5B Instruct', by: 'Alibaba Qwen', license: 'Apache-2.0', size: 1.1, ram: 3, good: 'Fast everyday chat on any computer', uri: 'hf:bartowski/Qwen2.5-1.5B-Instruct-GGUF/Qwen2.5-1.5B-Instruct-Q4_K_M.gguf' },
  { id: 'llama3.2-3b', name: 'Llama 3.2 3B Instruct', by: 'Meta', license: 'Llama 3.2 Community', size: 2.0, ram: 4, good: 'Balanced chat and writing', uri: 'hf:bartowski/Llama-3.2-3B-Instruct-GGUF/Llama-3.2-3B-Instruct-Q4_K_M.gguf' },
  { id: 'qwen3-4b', name: 'Qwen3 4B', by: 'Alibaba Qwen', license: 'Apache-2.0', size: 2.5, ram: 6, good: 'Smart all-rounder with reasoning', uri: 'hf:bartowski/Qwen_Qwen3-4B-GGUF/Qwen_Qwen3-4B-Q4_K_M.gguf' },
  { id: 'gemma3-4b', name: 'Gemma 3 4B Instruct', by: 'Google', license: 'Gemma Terms', size: 2.5, ram: 6, good: 'Writing and multilingual chat', uri: 'hf:bartowski/google_gemma-3-4b-it-GGUF/google_gemma-3-4b-it-Q4_K_M.gguf' },
  { id: 'qwen2.5-coder-7b', name: 'Qwen2.5 Coder 7B Instruct', by: 'Alibaba Qwen', license: 'Apache-2.0', size: 4.7, ram: 8, good: 'Coding assistant (recommended for Enterprise Code)', uri: 'hf:bartowski/Qwen2.5-Coder-7B-Instruct-GGUF/Qwen2.5-Coder-7B-Instruct-Q4_K_M.gguf' },
  { id: 'qwen2.5-7b', name: 'Qwen2.5 7B Instruct', by: 'Alibaba Qwen', license: 'Apache-2.0', size: 4.7, ram: 8, good: 'Strong general assistant', uri: 'hf:bartowski/Qwen2.5-7B-Instruct-GGUF/Qwen2.5-7B-Instruct-Q4_K_M.gguf' },
  { id: 'qwen2.5-coder-14b', name: 'Qwen2.5 Coder 14B Instruct', by: 'Alibaba Qwen', license: 'Apache-2.0', size: 9.0, ram: 16, good: 'Best local coding quality (needs 16 GB RAM)', uri: 'hf:bartowski/Qwen2.5-Coder-14B-Instruct-GGUF/Qwen2.5-Coder-14B-Instruct-Q4_K_M.gguf' },
];

export const PURPOSES = {
  chat: { label: 'Chat & writing', need: 'chat' },
  code: { label: 'Coding', need: 'code' },
  vision: { label: 'Seeing images', need: 'vision' },
  image: { label: 'Image generation', need: 'image' },
  stt: { label: 'Speech to text', need: 'stt' },
};
