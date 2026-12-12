## What and why

<!-- One or two sentences. If this changes the registry, say which model/channel/operation. -->

## Verification

<!-- Paste the command and its output. `verify.mjs` must pass; never report a result you did not run. -->

```bash
node scripts/verify.mjs
```

## Checklist

- [ ] `node scripts/verify.mjs` passes locally
- [ ] No API keys, tokens or account details in the diff, logs or screenshots
- [ ] If the registry changed: the model/parameter was checked against the provider's own schema
- [ ] If prices changed: the source and date are recorded in the registry entry
