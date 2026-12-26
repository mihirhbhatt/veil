# Supported LLMs — model families and where Veil watches them

Veil watches **chat websites**, not model weights. The reference catalogue
([Wikipedia: List of large language models](https://en.wikipedia.org/wiki/List_of_large_language_models))
lists *models*; many models share one hosted chat front-end (every GPT
model is reached through ChatGPT; every Claude model through claude.ai),
and open-weight models (Llama, Qwen, DeepSeek, Mistral, Gemma, …) are
reached through their maker's chat, multi-model front-ends, or a local
runner. This page maps the notable families to where Veil protects the
prompt **by default**, and how to cover everything else.

## Built-in coverage (no setup — granted at install)

| Chat front-end | Host(s) | Model families reached there |
|----------------|---------|------------------------------|
| ChatGPT | `chatgpt.com`, `chat.openai.com` | OpenAI GPT / o-series |
| Claude | `claude.ai` | Anthropic Claude |
| Gemini | `gemini.google.com` | Google Gemini |
| Perplexity | `perplexity.ai`, `www.perplexity.ai` | Sonar + hosted frontier models |
| Microsoft Copilot | `copilot.microsoft.com` | OpenAI models via Microsoft |
| DeepSeek | `chat.deepseek.com` | DeepSeek-chat / reasoner |
| Qwen | `chat.qwen.ai` | Alibaba Qwen / Tongyi |
| Meta AI | `meta.ai`, `www.meta.ai` | Meta Llama |
| Grok | `grok.com`, `www.grok.com` | xAI Grok |
| Mistral Le Chat | `lechat.mistral.ai` | Mistral / Mixtral |
| Kimi | `kimi.com`, `www.kimi.com` | Moonshot Kimi |
| Doubao | `doubao.com` | ByteDance Doubao |
| Poe | `poe.com` | Multi-model (GPT, Claude, Gemini, Llama, …) |
| HuggingChat | `huggingface.co/chat/*` | Open models hosted by Hugging Face |
| LMArena | `lmarena.ai` | Anonymous multi-model battles |
| You.com | `you.com`, `www.you.com` | AI search/chat (multi-model) |

Per-site on/off lives in the popup (`Watch this site`), like the original
five. HuggingChat is matched on `/chat` paths only, so Veil does not
inject into the rest of huggingface.co.

## Local and open-weight models

Open-weight releases (Llama, Qwen, DeepSeek, Mistral, Gemma, Phi, Falcon,
BLOOM, Yi, ChatGLM, …) are protected through whichever surface you chat
with them on:

- **Official/multi-model chats above** (Meta AI, Qwen, DeepSeek, Mistral,
  Poe, HuggingChat, LMArena).
- **Ollama via Veil's web app** — prompts are cloaked before they reach
  Ollama's local API (`server.py` / `providers.py`, loopback only).
- **Ollama UIs in the browser** (e.g. Open WebUI on `localhost:3000`) —
  add `localhost` (or `127.0.0.1`) as a custom domain in the popup; it is
  granted over http on that host, all ports. Same for any other local UI
  host you run.

## Everything else: custom domains

Any other hosted chat or console can be added in the popup (*Other AI
sites*): Veil asks Chrome for permission for that exact domain, then
watches its message box with the generic composer adapter. This is the
intended route for:

- **API playgrounds/consoles** — Google AI Studio (`aistudio.google.com`),
  OpenAI/Anthropic/Mistral developer consoles, OpenRouter chat — add the
  exact host you use. (These consoles sometimes expose several text
  fields; Veil picks the largest visible composer, and *Cloak draft* from
  the popup always works.)
- **Regional/national services** without a built-in entry (e.g. ERNIE,
  Hunyuan, Spark, YandexGPT front-ends) — same one-domain grant.
- **Enterprise AI gateways** your organization runs — grant your gateway's
  domain so prompts to internal tools get the same protection.

Custom domains are deliberately **not** pre-granted blanket permissions:
each one is an explicit, revocable, per-domain decision by the user
(removing it in the popup also removes the Chrome permission).

## What "covered" means

On a covered site Veil shows the live badge, pauses risky sends with a
masked warning, and offers cloak/tokenize (credentials always permanently
masked), manual masking, attachment scanning, sensitivity modes, and
Shield Mode — identical behavior on every site. It does not block access
to the site, and a user can always choose *Send original anyway*.

Coverage is best-effort per site editor: selectors live in one place
(`SITES` in `extension/src/content.js`) with a generic
largest-visible-composer fallback, because chat UIs rename their DOM
often. New models appear inside these same front-ends without any Veil
change; genuinely new *front-ends* are one custom-domain grant (or a
built-in candidate) away.

## Deliberately not built in

- **Model-only releases** with no public chat UI (research checkpoints,
  encoder models like BERT) — there is no composer to protect.
- **Enterprise consoles by default** (Azure AI Foundry, AWS Bedrock,
  Vertex AI, Watsonx) — organization-managed surfaces; grant the exact
  console domain if your org wants Veil there.
- **Mobile/desktop apps and raw APIs** — the extension only sees web
  pages. For API workflows, use Veil's web app/CLI skills, which cloak
  before the provider call.
