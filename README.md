# Domolia

Domolia is an Android reader for French interactive fiction. Play the protagonist while a narrator and a supporting cast respond to your actions. Your library starts empty. Write or import a book offline, or generate one from a short idea. Generation, narration and scene illustrations use the [OpenUncensored API](https://openuncensored.com/docs).

## Install a preview

1. Sign in to GitHub. Open the **Android preview** comment on the pull request or select a successful [Android run](https://github.com/Hyarius/Domolia/actions/workflows/android.yml).
2. Download `Domolia.apk`. The artifact is an installable APK, retained for 30 days. Check the SHA-256 digest in the comment if you transfer it to another device.
3. Install on Android 8 or later with an up-to-date Android System WebView (Chromium 102 or later). Allow installation from the browser or file manager only if you trust the build.
4. In **Réglages → Saisir ma clé API**, enter your own key. The app calls the authenticated credits endpoint and displays the remaining balance. **Vérifier la connexion** repeats this check.

PR previews have temporary signing certificates. Before changing builds, use **Réglages → Exporter ma bibliothèque** and save the ZIP outside the application. Android may require uninstalling the previous build. Uninstalling erases the app's local library and key. Import the library, then enter the key again. A new APK does not automatically install itself.

## Books, runs and scenes

- **Livres → Générer un livre** turns a short premise into a reusable book. The latest idea, pace and adult setting are kept in local WebView storage until you clear the draft or save the book. This draft is excluded from library exports. Failed generations leave the form available. **Ouvrir le brouillon** recovers valid fields from a readable reply in the current session, or starts with just the original idea. **Réessayer sans flux** makes a new paid request without streaming or forced JSON mode. No automatic retries. You can also use **Créer** to write a book manually. Edit the cast, context, player role, hidden information, directions, default pace and adult-fiction preference before starting.
- A book is a UTF-8 JSON document with `format` set to `domolia.book`, `version` set to `1` and a `book` object. See [the example](examples/lighthouse.domolia.json) and [the parser](app/books.js). Import a file with the upload button on the books screen. Review it and save it locally before use. Older books with cover indices still load. Existing stories keep their messages and scene illustrations.
- The optional `brief` contains the reader's starting idea, up to 3,600 characters. It is included in the exported book. The app copies it from reader input, independently of generated text, and sends it with each narration and recap outside the compressed memory. **Repartir de mon idée** opens a new draft and keeps the previous book. In an existing story, tap its title and choose **Recadrer l’histoire** to supply a missing brief or correct the scenario for future turns. This leaves the source book and previous messages intact.
- Each playthrough starts from its own snapshot. Changes to a book affect future runs. Send dialogue or actions, or press **Continuer** for another passage. Use **Libre** for mixed input, **Parole** for exact spoken words or **Action** for an attempted gesture. The selection resets after a successful turn. The current conversation is sent as alternating player and narrator messages. Five pacing presets steer the narrator from short exchanges to extended reading. The narrator receives different instructions for an opening, a direct reply, a continuation, repeated continuations and scene transitions. Up to three recent changes and the number of consecutive continuations carry through technical checkpoints. A true scene break resets them. The model may occasionally deviate.
- Long-press the latest reply and select **Autre version de la réponse** to generate an alternative with optional direction. This costs one text request. You can compare and discard it without changing the saved story. Accepting replaces the last turn. Illustrated turns, replies from older builds without turn boundaries and closed scenes are excluded.
- Long-press a character bubble to edit appearance, personality, history and voice. Each run stores up to 24 manual profiles independently of the generated summary. The model identifies characters by name, so keep names distinct. The journal includes scene history and editable facts for every subsequent turn.
- Long-press any dialogue or narration to request an illustration. The director reads that scene, uses the selected line as the focus and receives visual references. It receives recent framing from this scene and up to twelve visual identity descriptions from images at or before that moment in the same story. It does not receive other transcripts, previous image bytes or the cumulative summary. Visual continuity is guided by text and can vary between images. Images are attached to the selected line. Previously generated images are unchanged.
- Select **Préparer le prompt** for one paid text call. Review or edit the shot and description and inspect the resulting prompt before selecting **Valider et générer l’image**. Closing this form skips the image call. A failed image call reopens the editor for an explicit retry. The saved shot and description travel with the picture in library backups.
- Tap an illustration to create a variant. **Relancer avec ce prompt** reuses its shot and description with the current model and visual settings, without another text call. **Nouveau prompt** requests a fresh composition from the same passage and works for older pictures without a saved description. Both paths require confirmation and keep all existing images.
- The director has a 4,096-token completion limit, independent of reading pace. If its reply is truncated, empty or malformed, the app keeps the original error in the journal and makes no image request. **Décrire l’image moi-même** sends your own description directly to the image model with the selected style and rendering constraints. This option is also available on long press. It sends no transcript or cast profiles. Closing the form makes no new request.
- The reader controls scene changes. An end flag from the model only suggests a title. Use **Scènes et mémoire → Terminer la scène** to request a paid summary and open a continuation. Browsing scenes never triggers generation. Even after a restart, the last exchange remains visible and accepts a direct reply until the continuation has its own dialogue. Earlier scenes with subsequent dialogue are read-only.
- At 14,000 characters or 100 lines, the next send first requests a paid checkpoint summary. The draft and input mode survive a failed or declined summary. **Scènes et mémoire → Continuer sans résumé** keeps the previous memory and skips that call. All transcripts remain accessible. The first turn after a checkpoint or a direct reply across a scene break includes the last four lines (up to 450 characters each). Summaries retain up to 32 remembered characters and eight plot threads. Pin details that must survive a lossy recap.

## Models and visual style

- In **Réglages → Modèles d’IA**, select the text and illustration models separately and save. With a saved key, opening the panel fetches the [OpenUncensored catalogs](https://openuncensored.com/docs) via `GET /models?available=true` and `GET /images/models`. Refresh manually to check for changes. Catalogs are cached for this session. A small built-in list and your saved IDs remain usable if discovery fails. **Autre identifiant…** lets you enter a model ID manually. Availability, JSON support, style fidelity and pricing depend on the provider and model.
- In **Réglages → Style visuel**, pick a preset and optionally add details, or choose **Style libre** and enter your own description. Save to apply it to future illustrations across all books and active stories on this device. Both the art director and the image request receive the style. Image prompts are capped at 1,500 characters. Previous images are unchanged. Style travels with a library backup, independently of model defaults and individual book exports. There is no account synchronization.

## Inspect requests

Open **Réglages → Requêtes IA** to inspect request templates offline, even without an API key. Select an operation, audience, pace or input mode where applicable. The inspector runs the same builders as a live request with placeholders, the saved models and the saved visual style. Expand each message to inspect its role and contents, or open the full JSON body. The native authorization header stays masked.

Choose **Chaque appel payant** to review each actual generation before transmission, including automatic recaps and both steps of an illustration. **Images finales uniquement** is the default and pauses only the image request. Automatic composition still incurs a text call. This preference stays on the device. Declining a request prevents that call and leaves prior calls intact. The inspector shows private story text locally and does not add declined calls to the journal. Catalog and balance queries have no body.

For illustrated adult scenes, the director follows changes to clothing through the selected line, preserving deliberate poses and coverings. Explicitly established nudity is limited to stylized, non-photorealistic drawings of consenting fictional adults. The director keeps figures clothed for cinema, custom and general-audience requests. The provider controls the final rendering.

Open **Réglages → Journal IA** or the list icon on a book generation or chat screen. During a generation, tap the progress bar to open the current call. The journal tracks credits, books, turns, recaps, art direction and images separately. Book requests use streaming, with support for ordinary JSON replies. Other calls show network stages and received byte counts while waiting for a complete response.

Each entry shows the outgoing request, the assembled reply, timings, HTTP status, model, selected response headers, errors and usage when supplied. Validation failures are distinct from transport errors. A successful HTTP status alone does not mean a usable book was returned.

- The device retains technical details for the latest 50 calls. Message bodies and error text live only in WebView memory, capped at 65,536 characters per preview and roughly one million characters in total. Older bodies may be evicted early. Clearing the journal keeps active calls.
- The default JSON export contains technical fields only. An explicit opt-in adds available private texts, which can include prompts, story details, account balances and provider error messages. Review this file before sharing it. You can export a single request while it is still running.
- Authentication headers, binary image data and model reasoning fields are excluded. There is no remote log collection. The app cannot reconstruct calls made before diagnostics were installed.

## Provider and data handling

The native Android client sends bearer-authenticated requests only to `https://api.openuncensored.com/v1`. The API key is entered in a native dialog, encrypted using an AES-GCM key managed by Android Keystore and excluded from library exports. The bundled interface receives a presence flag and account balance. It receives no credential. The WebView is restricted to packaged files and private pictures. No analytics, account server or third-party scripts are required.

The default text model is `deepseek`. The default image model is `chroma`. Both can be changed in settings. Text models must support chat completions with JSON object output. Balance checks use `GET /credits`. Each new book, turn or recap uses a paid `POST /chat/completions`. An automatic illustration uses one text request plus one `POST /images/generations`. A manual illustration uses only the image request. Cancellation cannot guarantee a refund for a request already processed by the provider. The optional adult mode is for consenting fictional adults only. Provider restrictions still apply.

Stories are stored in the app's IndexedDB. Images use app-private storage. Backups contain readable story data, model settings and pictures. Keep them private. Restore replaces the current library. ZIP imports support up to 12 MiB of story JSON and 256 MiB of images. A single book export includes its setup and character definitions, without playthroughs or credentials.

## Build and verify

Use Linux, Node.js 22, JDK 17, Android SDK Platform 35, Build Tools 35.0.0, OpenSSL, zip and unzip. Set `ANDROID_HOME` to the SDK root.

```sh
node --test tests/*.test.mjs
bash scripts/build.sh
adb install build/Domolia.apk
```

The build script compiles resources and Java, produces DEX, aligns and signs the APK and checks its manifest, contents and signature. For a stable private build, supply a single-key PKCS#12 keystore as `DOMOLIA_KEYSTORE_B64` and its password as `DOMOLIA_KEY_PASSWORD`. Protect those values. Only builds on `main` use the optional GitHub signing secrets. Never include a provider key in CI.

The [workflow](.github/workflows/android.yml) runs domain tests and exercises the packaged UI in Chrome through a simulated Android message channel. A separate job downloads the exact artifact, verifies its digest and installs it on an Android 15 emulator. A dedicated write-scoped job updates the comment for same-repository pull requests. Forks can download the artifact from their Actions run. Provider billing and live model behavior require manual verification with a user-owned key.
