# PRISM-VIBGYOR

A single-question React Native and Expo client for ChatGPT. The local Node companion runs the [OpenAI open-source OAuth flow](https://developers.openai.com/siwc/token-sharing-open-source) and streams responses from the first visible model available to the signed-in account. The app displays the completed answer. MIT licensed.

## Run locally

Install Node 24, clone this repository and run `npm ci`. From the project root, use two terminals.

1. Start the local companion with `npm run server`.
2. Run `npm run web -- --localhost --port 8081` and open http://localhost:8081.
3. Choose **Continue with ChatGPT**. On the computer running Node, choose an eligible account and workspace in the system browser. Review the requested ChatGPT plan permission and return to the app.
4. Pick a prompt or enter a question and tap **Ask**. Check [ChatGPT usage](https://chatgpt.com/settings/usage) for plan limits or credits. Sign out before stopping the companion to revoke the renewable session.

For Android Emulator run `npm run android` with the Android SDK installed. The emulator uses 10.0.2.2. For a USB Android device use `adb reverse tcp:8787 tcp:8787` and set `EXPO_PUBLIC_API_URL=http://127.0.0.1:8787` before starting Expo. On a Mac use `npm run ios` for the iOS simulator. The companion must run on your computer during use. This is not a standalone phone login.

## Privacy and limits

Use on a trusted single-user computer only. The companion binds to loopback port 8787. Local processes can use its current session. Do not expose it through a tunnel or on a network. The browser callback is http://127.0.0.1:8787/auth/callback. The app sends each question to OpenAI with storage disabled and keeps no conversation history.

OAuth tokens stay in Node memory. After restarting Node, sign in again. Only the host ID, last issued client ID and account subject persist in ~/.prism-vibgyor/registration.json. Choosing another account replaces the saved registration on successful sign-in. Manage or disconnect permissions in ChatGPT settings. Eligibility depends on OpenAI and your workspace.

## Optional paid API mode

The default server ignores API keys and never falls back to API billing. To explicitly use separately billed API access, run `node server/index.mjs --api-key` with OPENAI_API_KEY, OPENAI_KEY or OPENAI set. Windows users can run `powershell -NoProfile -File .\server\start.ps1` for that mode. Reload the client after changing modes. Keep credentials out of EXPO_PUBLIC variables.

## Checks

Run `npm test`, `npm run typecheck` and `npm run lint`. The OAuth tests simulate the provider. The optional manual Verify OpenAI workflow tests separately billed API access using a repository secret named OPENAI. It does not verify a ChatGPT subscription.
