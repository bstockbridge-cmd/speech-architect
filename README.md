# Speech Architect — Guided Student Speech & Delivery Studio

A full-featured 5-step speech builder (`Plan → Build → Script → Rehearse → Export`) built with React, Vite, Express, and Groq's multimodal models.

## Current Groq Models Used
- **Reasoning & Scriptwriting:** `openai/gpt-oss-120b` (default), `qwen/qwen3.8-27b`, and `openai/gpt-oss-20b` (user-selectable in the top bar with automatic fallback)
- **Vision (Notes / Rubric / Slide Scan):** `qwen/qwen3.8-27b`
- **Speech-to-Text (Studio Recording):** `whisper-large-v3-turbo` (fallback: `whisper-large-v3`)
- **Neural Text-to-Speech:** `canopylabs/orpheus-v1-english` (6 English voices: `troy`, `autumn`, `diana`, `hannah`, `austin`, `daniel`)

## Import into Google AI Studio
1. Import `speech-architect-ai-studio-import.zip` (or this project folder) into Google AI Studio.
2. Open the **Secrets** panel in AI Studio and set `GROQ_API_KEY` to your Groq API key (`gsk_...`).
3. Run the app — AI Studio executes `npm install` and `npm run dev` on port `3000`.

## Run Locally
```bash
npm install
cp .env.example .env   # add your GROQ_API_KEY
npm run dev
```
