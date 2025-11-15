// src/lib/format.ts

/**
 * Converts a slug like "trail-activities" into "Trail Activities"
 */
export function formatCategoryName(slug: string): string {
    return slug
      .replace(/-/g, ' ') // Replace dashes with spaces
      .replace(/\b\w/g, char => char.toUpperCase()); // Capitalize first letter of each word
  }
  