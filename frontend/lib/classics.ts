// Papers people implement to learn ML, roughly in the order they are usually
// learned. Each imports from arXiv; an analysis already built for anyone is
// reused, so popular classics open instantly.
export interface ClassicPaper {
  arxiv: string;
  title: string;
  topic: string;
  why: string;
}

export const CLASSICS: ClassicPaper[] = [
  { arxiv: "1512.03385", title: "Deep Residual Learning (ResNet)", topic: "Vision", why: "Skip connections: why very deep nets train" },
  { arxiv: "1502.03167", title: "Batch Normalization", topic: "Training", why: "Normalising activations to train faster" },
  { arxiv: "1412.6980", title: "Adam", topic: "Optimisation", why: "The optimiser behind most of deep learning" },
  { arxiv: "1312.6114", title: "Auto-Encoding Variational Bayes (VAE)", topic: "Generative", why: "The reparameterisation trick" },
  { arxiv: "1706.03762", title: "Attention Is All You Need", topic: "Transformers", why: "Self-attention and the Transformer" },
  { arxiv: "2010.11929", title: "An Image is Worth 16x16 Words (ViT)", topic: "Vision", why: "Transformers on image patches" },
  { arxiv: "2006.11239", title: "Denoising Diffusion Probabilistic Models", topic: "Generative", why: "The noise schedule and denoising loss" },
  { arxiv: "2106.09685", title: "LoRA", topic: "Fine-tuning", why: "Fine-tuning with tiny low-rank updates" },
  { arxiv: "2104.09864", title: "RoFormer (Rotary embeddings)", topic: "Transformers", why: "Position as rotation, used in most LLMs" },
  { arxiv: "2103.00020", title: "CLIP", topic: "Multimodal", why: "Contrastive image-text training" },
  { arxiv: "2205.14135", title: "FlashAttention", topic: "Systems", why: "Exact attention with tiling" },
  { arxiv: "2312.00752", title: "Mamba", topic: "Sequence models", why: "Selective state-space models" },
];
