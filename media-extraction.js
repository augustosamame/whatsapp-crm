// Media extraction utilities for WhatsApp Web
// This module contains experimental and working media extraction code

const { ipcRenderer } = require('electron');

class MediaExtractor {
  constructor() {
    this.audioBlobCache = new Map();
  }

  // ============================================================================
  // IMAGE EXTRACTION (WORKING)
  // ============================================================================

  extractImages(messageElement) {
    const images = [];

    // Find all image elements
    const imgElements = messageElement.querySelectorAll('img[src]');

    imgElements.forEach((img, index) => {
      // Skip emoji images and small icons (like profile pictures)
      if (img.classList.contains('emoji') ||
          img.classList.contains('icon') ||
          img.width < 100 ||
          img.height < 100) {
        return;
      }

      try {
        // Create a canvas to convert image to base64
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');

        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;

        ctx.drawImage(img, 0, 0);

        // Get base64 data
        const base64 = canvas.toDataURL('image/jpeg', 0.8);

        images.push({
          index,
          base64,
          width: canvas.width,
          height: canvas.height,
          originalSrc: img.src
        });
      } catch (error) {
        // If canvas conversion fails (CORS), just store the URL
        images.push({
          index,
          base64: null,
          error: 'Could not convert to base64 (CORS)',
          originalSrc: img.src,
          width: img.width,
          height: img.height
        });
      }
    });

    return images;
  }

  // ============================================================================
  // AUDIO EXTRACTION (EXPERIMENTAL - NOT WORKING)
  // ============================================================================

  /**
   * Attempts to extract audio from a WhatsApp message element
   * NOTE: This currently does NOT work because WhatsApp uses encrypted media
   * that's decrypted internally and never exposed as accessible blobs.
   *
   * Keeping this code for future reference and experimentation.
   */
  async extractAudio(messageElement) {
    // Check for audio elements - look for multiple indicators
    const audioElement = messageElement.querySelector('audio');
    const audioPlayButton = messageElement.querySelector('[data-testid="audio-play"]') ||
                           messageElement.querySelector('[data-icon="audio-play"]') ||
                           messageElement.querySelector('[data-icon="audio-download"]') ||
                           messageElement.querySelector('button[aria-label*="Play"]');

    const pauseButton = messageElement.querySelector('[data-testid="audio-pause"]') ||
                       messageElement.querySelector('[data-icon="audio-pause"]');

    const audioContainer = messageElement.querySelector('[data-testid="audio-msg-container"]') ||
                          messageElement.querySelector('div[role="button"][aria-label*="audio"]');

    // If no audio indicators found, return null
    if (!audioElement && !audioPlayButton && !pauseButton && !audioContainer) {
      return null;
    }

    // Extract audio metadata (duration)
    const durationElement = messageElement.querySelector('[data-testid="audio-duration"]') ||
                           messageElement.querySelector('span[class*="duration"]') ||
                           messageElement.querySelector('span[aria-label*="duration"]');
    const duration = durationElement?.textContent || null;

    // Try to get audio source (this typically doesn't work)
    let audioSrc = null;

    if (audioElement) {
      // Check src attribute
      audioSrc = audioElement.src;

      // Also check source child element
      if (!audioSrc) {
        const sourceElement = audioElement.querySelector('source');
        audioSrc = sourceElement?.src;
      }

      if (audioSrc && audioSrc !== '' && !audioSrc.includes('blob:null')) {
        // We have a valid audio source! Try to convert to base64
        try {
          // Fetch the blob URL
          const response = await fetch(audioSrc);
          const blob = await response.blob();

          // Convert blob to base64
          const base64 = await this.blobToBase64(blob);

          const audioData = {
            duration,
            type: blob.type || 'audio/ogg',
            size: blob.size,
            base64: base64,
            downloaded: true
          };

          console.log('🎵 AUDIO EXTRACTED:', {
            duration: audioData.duration,
            type: audioData.type,
            size: audioData.size,
            base64Length: audioData.base64.length,
            base64Preview: audioData.base64.substring(0, 100) + '...',
            base64Full: audioData.base64
          });

          return audioData;
        } catch (error) {
          console.error('🎵 Audio fetch error:', error);
          return {
            duration,
            src: audioSrc,
            type: 'audio/ogg',
            base64: null,
            downloaded: true,
            error: `Could not extract audio: ${error.message}`
          };
        }
      }
    }

    // Audio exists but not yet downloaded/played
    return {
      duration,
      src: audioSrc || null,
      type: 'audio/ogg',
      base64: null,
      downloaded: false,
      note: 'Audio not downloaded - extraction not currently supported'
    };
  }

  async blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  // ============================================================================
  // EXPERIMENTAL INTERCEPTION CODE (NOT WORKING)
  // ============================================================================

  /**
   * This was an attempt to intercept audio at various browser API levels.
   * None of these methods successfully capture WhatsApp's audio because
   * WhatsApp likely uses:
   * - Encrypted media downloads
   * - Internal decryption with their own keys
   * - Direct audio buffer playback without exposed blob URLs
   *
   * Keeping this for reference.
   */
  setupAudioInterception() {
    const self = this;

    // 1. Intercept URL.createObjectURL
    const originalCreateObjectURL = URL.createObjectURL;
    URL.createObjectURL = function(blob) {
      const blobUrl = originalCreateObjectURL.call(URL, blob);

      if (blob && blob.type && blob.type.startsWith('audio/')) {
        console.log('🎵 BLOB URL CREATED:', {
          url: blobUrl,
          type: blob.type,
          size: blob.size
        });

        self.audioBlobCache.set(blobUrl, {
          blob: blob,
          type: blob.type,
          size: blob.size,
          timestamp: Date.now()
        });

        self.blobToBase64(blob).then(base64 => {
          console.log('🎵 AUDIO EXTRACTED (from blob):', {
            blobUrl: blobUrl,
            type: blob.type,
            size: blob.size,
            base64Length: base64.length,
            base64Full: base64
          });
        }).catch(err => {
          console.error('🎵 Failed to extract blob:', err);
        });
      }

      return blobUrl;
    };

    // 2. Intercept fetch for blob URLs
    const originalFetch = window.fetch;
    window.fetch = async function(...args) {
      const url = args[0];
      const response = await originalFetch.apply(this, args);

      if (typeof url === 'string' && url.startsWith('blob:')) {
        try {
          const clonedResponse = response.clone();
          const blob = await clonedResponse.blob();

          if (blob.type.startsWith('audio/') || blob.size > 1000) {
            const base64 = await self.blobToBase64(blob);
            console.log('🎵 AUDIO EXTRACTED (from fetch):', {
              url: url,
              type: blob.type,
              size: blob.size,
              base64Length: base64.length,
              base64Full: base64
            });
          }
        } catch (error) {
          // Silently ignore errors
        }
      }

      return response;
    };

    // 3. Intercept AudioContext
    if (window.AudioContext || window.webkitAudioContext) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      const originalDecodeAudioData = AudioContextClass.prototype.decodeAudioData;

      AudioContextClass.prototype.decodeAudioData = function(audioData, ...args) {
        console.log('🎵 AudioContext.decodeAudioData called:', {
          size: audioData.byteLength
        });

        try {
          const blob = new Blob([audioData], { type: 'audio/ogg' });
          self.blobToBase64(blob).then(base64 => {
            console.log('🎵 AUDIO EXTRACTED (from AudioContext):', {
              size: blob.size,
              base64Length: base64.length,
              base64Full: base64
            });
          }).catch(() => {});
        } catch (error) {
          // Silently ignore
        }

        return originalDecodeAudioData.apply(this, [audioData, ...args]);
      };
    }

    // 4. Intercept MediaSource
    if (window.MediaSource) {
      const originalAddSourceBuffer = MediaSource.prototype.addSourceBuffer;

      MediaSource.prototype.addSourceBuffer = function(mimeType) {
        const sourceBuffer = originalAddSourceBuffer.call(this, mimeType);
        const originalAppendBuffer = sourceBuffer.appendBuffer;

        sourceBuffer.appendBuffer = function(data) {
          if (mimeType.includes('audio') || mimeType.includes('ogg')) {
            console.log('🎵 MediaSource audio data:', {
              size: data.byteLength,
              mimeType: mimeType
            });

            try {
              const blob = new Blob([data], { type: mimeType });
              self.blobToBase64(blob).then(base64 => {
                console.log('🎵 AUDIO EXTRACTED (from MediaSource):', {
                  type: mimeType,
                  size: blob.size,
                  base64Length: base64.length,
                  base64Full: base64
                });
              }).catch(() => {});
            } catch (error) {
              // Silently ignore
            }
          }

          return originalAppendBuffer.call(this, data);
        };

        return sourceBuffer;
      };
    }

    console.log('🎵 Audio interception setup complete (experimental - may not work)');
  }
}

module.exports = MediaExtractor;
