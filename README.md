# Tarayya

*Your money, in partnership.* Tarayya is Hausa for partnership or union.

A private money records app for two people. This is an early version, for pretend figures only.

- **Records stay on the phone.** They are encrypted, and open with a PIN, Face ID or a fingerprint.
- **No server.** Syncing through each person's own Google Drive is planned and not built yet.
- **Works offline** once it has been opened, and can be added to the home screen.

## Files
| File | What it does |
| --- | --- |
| `app.js` | Screens, figures, app lock and export |
| `vault.js` | Encryption and storage |
| `sw.js` | Offline copy of the app. Raise the number in `CACHE` with every release |
| `unlock-test/` | A separate test of Face ID, fingerprint and PIN with pretend data |

There is no build step. To run it: `python3 -m http.server 8822`, then open `http://localhost:8822`.

Never put real names, figures or keys in this repository.
