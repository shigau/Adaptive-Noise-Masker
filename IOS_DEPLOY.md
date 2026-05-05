# iPhone deployment notes

This prototype uses the browser microphone through `getUserMedia`, so iPhone/Safari needs a secure context.

## Recommended path

Deploy these static files to an HTTPS host:

- `index.html`
- `styles.css`
- `app.js`
- `manifest.webmanifest`
- `icon.svg`

Good simple hosts:

- Netlify
- Vercel
- GitHub Pages

After deployment:

1. Open the HTTPS URL in Safari on iPhone.
2. Tap `Start`.
3. Allow microphone access.
4. Choose the working `Mic input` if multiple inputs appear.
5. Adjust `Mic sensitivity` if the spectrum is too quiet.
6. Use Safari's share menu and `Add to Home Screen` if you want app-like launch.

## Local network caveat

`http://127.0.0.1:4173/` only works on the same device that is running the server. On iPhone, `127.0.0.1` points to the iPhone itself, not the Mac.

Opening `http://<your-mac-ip>:4173/` from iPhone may load the page, but microphone access usually fails because it is not HTTPS.

## Native app path

If the prototype needs to become a real iOS app, wrap the web app with Capacitor and request iOS microphone permission natively. That avoids the HTTPS-local-network issue and gives better control over audio routing.
