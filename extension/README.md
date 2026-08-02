# Extension

React + TypeScript + Vite + Zustand browser extension.

## Local setup

1. Install dependencies:

```bash
npm install
```

2. Build the extension:

```bash
npm run build
```

3. Load the generated extension from Vite's output directory in Chrome, Edge, Brave, or Firefox.

## Notes

- Set the backend URL in the extension settings page after install.
- The extension requests host permission for the backend origin you enter.
- Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in the extension build environment.
- Add the Chrome extension redirect URL from `chrome.identity.getRedirectURL("supabase-auth")` to your Supabase Auth redirect allow list.
- ChatGPT and Claude capture logic lives in `src/content/adapters.ts`.
- Optional Sentry support is enabled with `VITE_SENTRY_DSN`.
