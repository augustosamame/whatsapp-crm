# Build Icons Directory

## Required Platform-Specific Icons

Please add the following platform-specific icon files:

1. **icon.ico** - Windows icon (256x256 pixels, .ico format)
2. **icon.icns** - macOS icon (512x512 pixels, .icns format)
3. **icon.png** - Linux icon (512x512 pixels, PNG format)

## How to Generate Icons

### Windows (.ico)
Use a tool like:
- ImageMagick: `convert icon.png -define icon:auto-resize=256,128,96,64,48,32,16 icon.ico`
- Online converters: convertio.co, cloudconvert.com

### macOS (.icns)
Use a tool like:
- iconutil (macOS): Create .iconset folder with various sizes, then `iconutil -c icns icon.iconset`
- png2icns: `png2icns icon.icns icon.png`

### Linux (.png)
- Simply use a 512x512 PNG file
- Ensure transparency is preserved

## Notes

These icons are required for electron-builder to create platform-specific installers.
The application will fail to build without these files.
