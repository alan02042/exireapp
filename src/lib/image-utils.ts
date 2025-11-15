// src/lib/image-utils.ts

/**
 * Constructs the URL for a resized image based on the original URL and a specified size.
 * Supports Firebase Storage URLs and services like placehold.co.
 *
 * Firebase:   original.jpg → original_200x200.jpg
 * Placehold:  https://placehold.co/600x400.png → https://placehold.co/200x200.png
 *
 * @param originalUrl The public URL of the original uploaded image.
 * @param size A string representing the desired size (e.g., '200x200', '400x400', '1024x1024').
 * @returns The new URL pointing to the resized image, or the original URL if invalid or unprocessable.
 */
export function getOptimizedImageUrl(
  originalUrl: string,
  size: '200x200' | '400x400' | '1024x1024' | string
): string {
  if (!originalUrl) return '';

  try {
    const decodedUrl = decodeURIComponent(originalUrl);
    const url = new URL(decodedUrl);

    if (url.hostname === 'placehold.co') {
      // Handle Placehold.co resizing
      const pathSegments = url.pathname.split('/');
      const lastSegment = pathSegments.pop() || '';

      const dimensionRegex = /^\d+x\d+/;
      if (dimensionRegex.test(lastSegment)) {
        const extensionMatch = lastSegment.match(/\.(\w+)$/);
        const extension = extensionMatch ? extensionMatch[0] : '.png';
        const newLastSegment = `${size}${extension}`;
        url.pathname = [...pathSegments, newLastSegment].join('/');
      } else {
        url.pathname = `/${size}.png`;
      }

    } else {
      // Handle Firebase Storage (or similar) _WxH filename suffix
      const pathSegments = url.pathname.split('/');
      const fullFileName = pathSegments.pop();

      if (!fullFileName) {
        console.warn("⚠️ Firebase-style URL missing filename:", originalUrl);
        return originalUrl;
      }

      const lastDotIndex = fullFileName.lastIndexOf('.');
      if (lastDotIndex === -1 || lastDotIndex === 0) {
        console.warn("⚠️ Filename has no valid extension:", fullFileName);
        return originalUrl;
      }

      const baseName = fullFileName.substring(0, lastDotIndex);
      const extension = fullFileName.substring(lastDotIndex);
      const optimizationSuffixRegex = /_\d+x\d+$/;
      const cleanedBaseName = baseName.replace(optimizationSuffixRegex, '');

      const newFileName = `${cleanedBaseName}_${size}${extension}`;
      pathSegments.push(newFileName);
      url.pathname = pathSegments.join('/');
    }

    return url.toString();
  } catch (error) {
    console.error("❌ Error constructing optimized image URL for:", originalUrl, error);
    return originalUrl;
  }
}
