# Morning Read (reader app)

A home-screen web app for the private daily morning read. This public repo holds only the app's code and made-up demo data: no news, no preferences, no keys.

- The app reads each day's edition from the private repo through the GitHub API, with a fine-grained key limited to that one repo (Contents: read and write). The key is stored only on the phone.
- More/Less taps are saved to `feedback/app/` in the private repo; the next morning run reads them.
- `?demo=1` shows sample data without a key.

Install: open the site in Safari on iPhone → Share → Add to Home Screen.
