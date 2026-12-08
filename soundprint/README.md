# SoundPrint (prototype, format v1)

## Run it
- Desktop: open this folder in VS Code and use Live Server (http://127.0.0.1:5500).
- Phone / install as an app: upload the folder to any static web host with HTTPS, open it once,
  then "Install app" / "Add to Home screen". It then works offline.
- After editing any file, change VERSION in service-worker.js or the old copy stays cached.

## Files
index.html, style.css, app.js (interface), encoder.js, decoder.js,
format.js (shared: checksums, Reed-Solomon, PNG), manifest.json, service-worker.js, icons.

## Architecture
audio bytes -> deflate (only if it saves over 1%) -> split into parts -> header + part
-> Reed-Solomon(255,223) blocks, interleaved -> hidden in the low 4 bits of each R,G,B value
-> high 4 bits show a sonogram of the audio -> PNG.

Header: "SNDP", version, audio format, compression flag, name length, original size, stored size,
part count, part index, part length, part CRC32, SHA-256 of the original file, file name, header CRC32.
Audio is output only if the SHA-256 matches.

## Capacity per image (after error correction, 1.5 bytes per pixel before it)
| Image       | Holds    |
|-------------|----------|
| 640 x 320   | 262 KB   |
| 1024 x 1024 | 1.31 MB  |
| 2048 x 2048 | 5.25 MB (largest; bigger files are split) |

Error correction takes 32 of every 255 bytes and repairs up to 16 bad bytes per block.

## Measured with generated test audio (tones and noise, not commercial music)
| File                    | Size    | After compression | Images |
|-------------------------|---------|-------------------|--------|
| MP3, 8 s                | 129 KB  | 98%               | 1      |
| OGG, 8 s                | 73 KB   | 99%               | 1      |
| WAV, 8 s                | 706 KB  | 86%               | 1      |
| MP3, 4 min, 128 kbps    | 3.8 MB  | 96%               | 1 (6.5 MB PNG) |
| MP3, 7 min, 128 kbps    | 6.7 MB  | 96%               | 2      |
Real recordings will compress differently, especially WAV.

## Limits
- The PNG must arrive unchanged. Send it as a file/document. Photo sharing, resizing, JPEG
  conversion and screenshots destroy the data.
- These images cannot be scanned with a camera: 4-bit colour differences do not survive a lens.
- Files up to 25 MB.

## Camera scanning (Phase 4, not built)
Estimates, not tested: one QR code holds at most 2,953 bytes. A custom 200x200 four-colour grid might
carry about 7 KB per photo, so a 4-minute MP3 would need several hundred pictures. Options:
1. Printed/still image mode for very short clips only.
2. Animated code: one screen flashes frames, the other phone's camera collects them.
