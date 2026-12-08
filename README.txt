NETZAR persistent player with SoundPrint

INSTALL (VS Code)
1. Back up your NETZAR folder.
2. Copy these into it, next to netzar_homepage.html, replacing same names:
     netzar_player.html, netzar_player.js, main.js, sw.js
     the whole "soundprint" folder
3. Copy your icon-512.png into the "soundprint" folder (it was not sent to me).
   Without it SoundPrint cannot be installed for offline use in a browser.
Keep NETZAR's own index.html and style.css where they are.

RUN AS DESKTOP APP
Terminal > New Terminal, then:  npm start

RUN IN A BROWSER
Install the "Live Server" extension, right-click netzar_player.html >
Open with Live Server. The browser and desktop app keep separate saved data,
so SoundPrint library images saved in one do not appear in the other.

IF A BROWSER SHOWS THE WRONG PAGE OR STYLE
An earlier SoundPrint may still be cached at the same address. In the browser
press F12 > Application > Storage > Clear site data, only if you have nothing
saved there that you need (it also erases libraries and your profile).
Safer: F12 > Application > Service workers > Unregister, then reload.

Reloading netzar_player.html stops the music and clears the track.
