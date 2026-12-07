HIM+ talks to any OpenAI-compatible provider.

1. **Already use the HIM+ desktop app?** Nothing to do — the panel reads its `config.json`, including the DPAPI-encrypted API key, and offers every enabled model in the model picker.
2. **No desktop config?** The panel shows a short form: base URL, API key and model id. It is saved to your VS Code settings as `him.provider.*`.

The desktop configuration always wins when it has an enabled model; the settings provider is the fallback that makes HIM+ usable on its own.
