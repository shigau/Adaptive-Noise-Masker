# Adaptive Noise Masker

Adaptive Noise Masker is a local-first browser prototype that analyzes ambient sound from your microphone and generates adaptive masking noise. It is designed for steady distractions such as HVAC hum, traffic rumble, or high-frequency whine.

The app does not record or upload microphone audio. Analysis and sound generation happen in the browser.

## What it does

- Shows a live frequency spectrum from the selected microphone.
- Generates masking noise with a base layer plus low-frequency and high-frequency support layers.
- Smoothly adapts to sustained noise instead of chasing short, sudden sounds.
- Lets you choose the microphone input and adjust analysis sensitivity.
- Includes a safety cap and session/output status text.

## What it does not do

- It does not physically cancel sound like dedicated active noise cancellation hardware.
- It is not a medical device or hearing protection device.
- It does not measure calibrated dB levels.
- It should not be used where alarms, traffic, nearby speech, or other safety-critical sounds must stay audible.

## Hearing safety

Start with low device volume. Stop using the app if you notice ear pain, ringing, pressure, fatigue, or discomfort. Take breaks during long sessions.

The output percentage shown in the app is relative to the browser audio graph. It is not a sound pressure level and cannot prove that the listening level is safe.

## iPhone and mobile use

Mobile browsers generally require HTTPS for microphone access. GitHub Pages provides HTTPS, so the recommended public deployment is:

```text
https://YOUR_USER.github.io/adaptive-noise-masker/
```

On iPhone, open the site in Safari, tap `Start`, allow microphone access, and choose the working `Mic input` if needed.

## GitHub Pages deployment

Place these files at the repository root:

- `index.html`
- `styles.css`
- `app.js`
- `manifest.webmanifest`
- `icon.svg`
- `.nojekyll`

Then enable:

```text
Settings -> Pages -> Build and deployment
Source: Deploy from a branch
Branch: main
Folder: / (root)
```

## License

MIT. See `LICENSE`.
