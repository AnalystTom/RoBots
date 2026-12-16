# Voice model download: packaged-app proof

Every run below used the packaged Linux x64 app on a Linux test machine (Xvfb display), with a fresh, throwaway profile each time.
None of it was run on macOS. Mac behaviour is unverified.

## What was tested

| Label | What it is |
|---|---|
| Stock 0.79.0 | The released `RoBots-0.79.0` Linux AppImage. It is the build family behind the reported screenshot. |
| Stock 0.89.1 | The released `RoBots-0.89.1-x86_64.AppImage`, sha256 `e5c443c507a8c49fe36f0b17ac3dafae4fc3687696ead197490fdf3200db9650`. It matches the release `SHA256SUMS.txt`. Its `app.asar` sha256 is `dea7c46a70c5fd466a87c9425cbe63f65081617ef7c4ceec4b8adab10a342ad1`. |
| Fixed | The same 0.89.1 package, with `out/main` replaced by `bun run build` output from commit `3f528fd4d76fbcd6b6ad4f2eb34846f88e3050bc`. That is this branch's head when the proof ran. The packaged `out/main/index.js` is byte-identical to the build output: sha256 `3fc5226e099c240631c942195eda3121f5ec1a43b312930131a5a97821a90859`. The repacked `app.asar` sha256 is `971656c5ae207024ac592d8d93e230ded1c859ba2402cdf8f5fde2de3cc6dbd0`. Only the main process changed. The renderer, preload and native modules are the released 0.89.1 files. |

Shared conditions:

- **Account:** a local copy of the account service (`scripts/e2e-local-auth-api.ts`). Sign-in used a new disposable `@example.test` address and the development sign-in code. No real account was used.
- **Provider:** the fake Codex CLI from `scripts/dev-automation/bench-fake-codex.ts`. No real AI provider was contacted.
- **Model:** the real Parakeet TDT 0.6B v3 int8 dictation model, downloaded from Hugging Face. It is 670,478,772 bytes in 4 files: `encoder.int8.onnx` 652,184,281, `decoder.int8.onnx` 11,845,275, `joiner.int8.onnx` 6,355,277 and `tokens.txt` 93,939. The voice conversation also fetches the Supertonic 3 speech model (145,296,838 bytes) first.
- **Audio:** a public-domain 16 kHz mono WAV clip of the 1961 inaugural address line "Ask not what your country can do for you…". It contains no private speech.
- **Low disk:** the profile folder was a size-limited tmpfs, mounted in a private user and mount namespace, so the real disk was never filled.
- **Network failures:** a local HTTP CONNECT proxy, passed to the app with `--proxy-server`. It can refuse every tunnel (offline), close a tunnel after a set number of bytes (interrupted), or pass traffic through. It logs every tunnel it opens.

## Results

### Before the fix (stock builds)

| Build | Case | Result |
|---|---|---|
| Stock 0.79.0 | 117 MiB free | `Could not download the voice model. Try again.` after 2.3 s. This is the message in the report. The real cause was a full disk. |
| Stock 0.89.1 | Clean profile, normal disk | Real download ready in 19.4 s. Transcription after a restart is correct. |
| Stock 0.89.1 | 117 MiB free | `There is not enough free disk space…` after 3.2 s, but only after writing until the disk was full. |
| Stock 0.89.1 | 860 MiB free | Ready in 9.4 s. Transcription is correct. |
| Stock 0.89.1, real UI | 512 MiB free, Start voice conversation | The Hold to talk overlay showed "Getting ready" up to 45 %, filling the disk. Then it showed the disk-space error, 7.2 s after the click. See `01-before-stock-0.89.1-low-space.png`. |

### After the fix (this branch)

| Case | Result |
|---|---|
| 117 MiB free | Refused after 579 ms, before any model byte was written: `There is not enough free disk space for the voice model. Free some space, then try again.` |
| Clean profile, normal disk | Real Hugging Face download ready in 16.8 s. 4 files, 670,478,772 bytes, no `.part` file left. Transcription is correct (8.2 s, first run, cold model load). |
| Restart on the same profile | Ready from the cache in 623 ms, with no download. Two transcriptions are correct (5.7 s, then 1.1 s). |
| 860 MiB free | Ready in 8.5 s. Transcription is correct. |
| Offline (every tunnel refused) | After 789 ms: `Could not connect to huggingface.co to download the voice model. Check the internet connection and the proxy settings, then try again.` The model folder stays empty. |
| Interrupted (tunnel closed after 150,002,257 bytes) | The same network error after 4.2 s. The model folder is empty afterwards, so no `.part` file is left behind. |
| Retry with the network back | Ready after 36.3 s. Exactly the 4 expected files, with the sizes above. |
| Prepare again | Ready in 523 ms. The proxy log shows no new Hugging Face tunnel, so nothing downloaded twice. |
| Transcription after retry | Correct (6.7 s). |
| Real UI, 512 MiB free, Start voice conversation | The speech model downloads ("Getting ready" up to 17 %). The dictation download is then refused before it starts. The Hold to talk overlay shows the disk-space error 4.5 s after the click. See `02-after-fixed-low-space.png`. |
| Model folder not writable (mode 500) | After 535 ms: `RoBots cannot write the voice model to its data folder. Give RoBots write access to the folder, then try again.` Nothing is written. |
| Real UI, recovery: 1200 MiB volume with 900 MiB taken, Start voice conversation | The disk-space error shows in the Hold to talk overlay 7.7 s after the click. See `03-recovery-low-space-error.png`. |
| Real UI, recovery: free the 900 MiB, end the conversation, start it again | The download runs and the overlay reaches Hold to talk in 13.8 s, with no error. See `04-recovery-ready.png` and `05-low-space-recovery.mp4`. |

## Files

- `01-before-stock-0.89.1-low-space.png`: stock 0.89.1, Hold to talk overlay after it filled the disk.
- `02-after-fixed-low-space.png`: fixed build, the same overlay, refused before the dictation download.
- `03-recovery-low-space-error.png`: fixed build, the disk-space error before space is freed.
- `04-recovery-ready.png`: fixed build, the overlay ready after space is freed and the conversation is started again.
- `05-low-space-recovery.mp4`: 43 s screen recording of sign-in, the low-space error, freeing space and the successful second start.

## Not covered

- macOS and Windows. Nothing here was run on a Mac. The reported Mac (117 MiB free) is unverified.
- The fixed build reuses the released 0.89.1 renderer and native modules. A full release build of this branch was not packaged.
