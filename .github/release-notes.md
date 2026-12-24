## Download

Pick the file for your device from **Assets** below.

| Your device | Download |
| --- | --- |
| Windows (most PCs) | `Enterprise-…-win-x64-setup.exe` |
| Windows on ARM (for example Surface Pro X, Snapdragon laptops) | `Enterprise-…-win-arm64-setup.exe` |
| Windows, without installing | `Enterprise-…-win-x64-portable.exe` |
| Mac with Apple silicon (M1 or newer) | `Enterprise-…-mac-arm64.dmg` |
| Mac with an Intel processor | `Enterprise-…-mac-x64.dmg` |
| Linux (most PCs) | `Enterprise-…-linux-x86_64.AppImage`, or the `.deb` for Ubuntu/Debian |
| Linux on ARM | `Enterprise-…-linux-arm64.AppImage` |
| Android phone or tablet (Android 8 or newer) | `Enterprise-…-android.apk` |
| iPhone or iPad | Nothing to download: see below |
| Your own website (the web app) | `Enterprise-…-web.zip` |

These builds are not code-signed yet, so your computer will ask before opening them the first time:

- **Windows:** if SmartScreen appears, click **More info**, then **Run anyway**.
- **macOS:** open the .dmg, drag Enterprise to Applications, then right-click it and choose **Open** (or allow it in System Settings → Privacy & Security).
- **Linux AppImage:** make it executable (right-click → Properties → Allow executing, or `chmod +x`), then open it.

**Android:** download the `.apk` on your phone or tablet and open it. Android asks once whether your browser may install apps: allow it, then tap **Install**.

**iPhone and iPad:** open [horseyherd.github.io/Enterprise](https://horseyherd.github.io/Enterprise/) in Safari, tap **Share**, then **Add to Home Screen**. Enterprise then opens full screen from its icon and works without internet after the first visit.

**The web app:** unzip `Enterprise-…-web.zip` onto any web server that uses HTTPS. It is the same app as the iPhone and iPad version.

On phones, tablets and the web, every app is there, with your work kept on the device (use **Export project file** in the project menu to move it elsewhere). A few things need the desktop app for Windows, macOS or Linux: Enterprise's own local AI models (add a key from an AI provider instead), running and building code in languages other than JavaScript and Python, Enterprise Server, and the Terminal.

To use local AI on a computer, open Settings → AI models after installing and download a model, or add a key from an AI provider.
