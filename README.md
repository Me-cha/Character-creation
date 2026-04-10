<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Run the multi-provider image studio

This app now supports provider and model selection across Gemini, OpenAI, xAI Grok, and fal. The provider and model registry lives in `src/config/providers.json`, and runtime dispatch is handled by `src/services/imageGenerationFactory.ts`.

View your app in AI Studio: https://ai.studio/apps/6fa92b17-69b0-4143-ad6b-849b0ee61a7e

## Run Locally

**Prerequisites:** Node.js

1. Install dependencies:
   `npm install`
2. Optionally set any provider keys you want in [.env.local](.env.local) using the names from [.env.example](.env.example)
3. You can also paste provider-specific API keys into the app UI; they are stored locally in the browser for this machine
4. Run the app:
   `npm run dev`

## Notes

- This is a client-side app. Provider API keys entered in the browser are convenient for local use, but they are not appropriate for a production deployment.
- fal recommends a server-side proxy for browser apps. This project currently uses direct client credentials for local workflows.
- If you want to add or remove models, parameter controls, or provider defaults, update `src/config/providers.json`.
