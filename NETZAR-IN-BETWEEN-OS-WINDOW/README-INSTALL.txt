NETZAR — IN BETWEEN DESKTOP WINDOW (WINDOWS)

WHAT THIS DOES
- Open NETZAR Yellow and press In Between on an item from Yellow, Green, or Blue.
- The selected content opens in its own native desktop window.
- The window is always-on-top over normal Windows applications, so it stays visible while you switch apps.
- Drag the top bar to move it. Use X to close it.
- Closing the floating window does not delete or change the original library item.
- Yellow's existing design and library are preserved.

INSTALL / RUN
1. Extract this ZIP into a normal folder.
2. Open that extracted folder in VS Code.
3. Open Terminal > New Terminal.
4. Run: npm.cmd install
5. Run: npm.cmd start

IMPORTANT
- Keep all files in this folder together.
- package.json is included; do not create an empty one.
- First install needs internet access to download Electron and QRCode.
- This is the Electron desktop build. The ordinary Chrome/PWA page cannot stay above other Windows apps.
- Windows top-most windows stay above normal app windows. Exclusive full-screen games and some protected/system surfaces can cover them. Showing on every Windows virtual desktop depends on Windows/Electron support.
- This build uses its own Electron browser storage. Chrome's profile storage is separate.
