---
name: external-apis
description: Use before writing code that calls an outside HTTP API, cloud model, SDK or CLI (OpenAI-compatible endpoints, NVIDIA/OpenRouter/Groq, Stripe, GitHub, any REST service). How to confirm the real endpoint, auth, model/resource names and response shape with a live request first, and how to handle keys safely.
---

# Calling external APIs

Never write an API call from memory. Hosts, paths, model ids and response fields change, and a guessed one fails silently at runtime. Confirm everything with a real request *before* writing the code.

## 1. Confirm the facts with a live request
1. Find the official base URL in the provider's docs or in config already in this repo / on this machine (grep for the provider name). Do not invent a host (e.g. NVIDIA is `https://integrate.api.nvidia.com/v1`, not `api.nvidia.com`).
2. List what exists before choosing a name: `curl -s <base>/models | jq -r '.data[].id'`. Pick an id from that list; never make one up.
3. Make the smallest real call with curl, the key read from the environment (never typed into the command):
   ```sh
   jq -n '{model:"<id>", messages:[{role:"user",content:"Say hi"}], max_tokens:64}' \
     | curl -sS -w '\nHTTP %{http_code}\n' -H @<(printf 'Authorization: Bearer %s\n' "$KEY") \
       -H 'Content-Type: application/json' -d @- <base>/chat/completions
   ```
4. Read the actual response: status code, where the text is (`choices[0].message.content`?), `finish_reason`, error format. If content is `null` and `finish_reason` is `length`, it is a reasoning model that spent the budget thinking: raise `max_tokens` or turn thinking off (`chat_template_kwargs: {enable_thinking:false}` on NVIDIA NIM, `reasoning_effort` elsewhere), then re-test.
5. Write the code to match what you saw, then run the code itself against the API (not just curl) and show the output.

## 2. Auth
- Every request path sends the key. If there are two implementations (e.g. a shell script and an app, or Linux and Windows code), check each one sends the header; one missing header = 401.
- Pick one key lookup order (e.g. saved setting, then env var) and use the same order everywhere.
- 401/403: first check the request actually carries the header (log header *names*, or point the base URL at a local listener), then check the key.

## 3. Secrets
- Never print, log, commit or echo a key. When you must show one, show only its length or first 6 chars.
- Don't put keys on a command line (`curl -H "Authorization: Bearer $KEY"` shows up in `ps`); pass them as a header file (`-H @file` or `-H @<(...)`) or stdin.
- Keys entered in a UI: obscure the field always; let the user clear a saved key.
- GUI apps and background services don't read `~/.bashrc`/`~/.zshrc`; a key exported there is invisible to them. Prefer a config file or the app's own settings.

## 4. Failures must be visible
- Don't use `curl -f`/`-sf` or `catch (_) { return null; }` around API calls: they turn "wrong URL", "bad key" and "unknown model" into silent nothing. Surface the status code and the first ~300 chars of the error body.
- Set timeouts that fit the work (a long transcript can take minutes), and say which one fired.

## Report
State the exact endpoint and model you verified, the live call you made and its HTTP status, and that the real code path (not only curl) produced the expected output.
