# Tarayya

*Your money, in partnership.* Tarayya is Hausa for partnership or union.

A private money records app for two people. This is an early version, for pretend figures only.

- **Records stay on the phone.** They are encrypted, and open with a PIN, Face ID or a fingerprint.
- **No server.** Each phone keeps a copy in its owner's own Google Drive and can only read the partner's. The Drive copy is protected by the Google account, not by the app's PIN.
- **Changing a partner's entry** needs their approval on their own phone.
- **Works offline** once it has been opened, and can be added to the home screen.

## Files
| File | What it does |
| --- | --- |
| `app.js` | Screens, figures, app lock and export |
| `vault.js` | Encryption and storage |
| `sync.js` | Google sign-in, Drive files, and checks on every file read |
| `setup.txt` | The app's Google setup link: client ID, browser API key and project number. These are public by design; the key only works on this site. A client secret never goes here |
| `sw.js` | Offline copy of the app. Raise the number in `CACHE`, and `VER` in `app.js`, with every release |
| `privacy/` | The public privacy page |
| `unlock-test/` | A separate test of Face ID, fingerprint and PIN with pretend data |

There is no build step. To run it: `python3 -m http.server 8822`, then open `http://localhost:8822`.

Never put real names, figures or any other key in this repository.
